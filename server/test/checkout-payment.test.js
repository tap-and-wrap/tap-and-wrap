import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { startTestDatabase } from './helpers/database.js';
import { env } from '../src/config/env.js';
import { Category } from '../src/models/Category.js';
import { DiscountCode } from '../src/models/DiscountCode.js';
import { DiscountRedemption } from '../src/models/DiscountRedemption.js';
import { Product } from '../src/models/Product.js';
import { CheckoutIntent } from '../src/models/CheckoutIntent.js';
import { Upload } from '../src/models/Upload.js';
import { Order } from '../src/models/Order.js';
import { GiftBoxComponentSetting } from '../src/models/GiftBoxComponentSetting.js';
import { ShippingConfig } from '../src/models/ShippingConfig.js';
import { GOVERNORATES } from '../src/commerce/promotions.js';
import { OrderSettlement } from '../src/models/OrderSettlement.js';
import { addCartItem, readCart, removeCartItem, updateCartQuantity } from '../src/commerce/cart.js';
import { checkoutQuote, prepareCheckout, previewManualCheckout, validateCheckoutDiscount, placeOrder, findOwnedCheckoutSubmission } from '../src/commerce/orders.js';
import { prepareCheckoutPayment, submitCheckoutPaymentProof, ownedCheckoutPayment, cancelCheckoutPayment, presentCheckoutPayment } from '../src/commerce/checkout-payment.js';
import { approvedInstaPayDestination, presentOrder } from '../src/commerce/order-presentation.js';
import { signUpload, completeUpload, openPrivateUpload } from '../src/commerce/uploads.js';
import { createMemoryStorage, setStorageForTests } from '../src/commerce/storage.js';
import { publishConfiguration } from '../src/engraving/configuration.js';
import { engravingQuote } from '../src/engraving/pricing.js';
import { commerceOwnerContext } from '../src/commerce/ownership.js';
import { INITIAL_ENGRAVING_TYPES, FONT_REGISTRY, ICON_REGISTRY } from '../../shared/engraving/definitions.mjs';
import { mutateOrderAccounting, accountingSummary } from '../src/commerce/order-accounting.js';
import { saveAddOnSettings } from '../src/commerce/signature-add-ons.js';
import { setGiftBoxCheckoutPoliciesForDisposableTest } from '../src/gift-box/checkout-guard.js';
import { giftCartInput, giftCartPolicy, seedGiftCartSettings } from './helpers/gift-box-cart-fixtures.js';

const owner=`guest:${'a'.repeat(64)}`, other=`guest:${'b'.repeat(64)}`;
const customer={name:'Isolated Customer',phone:'01012345678',governorate:'cairo',address:'Disposable local fixture address'};
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADElEQVQImWO4NbsXAARVAgOYIL6CAAAAAElFTkSuQmCC','base64');
let database,product,storage;const previous={...env};
before(async()=>{database=await startTestDatabase({models:Object.values(mongoose.models),transactions:true});});
after(async()=>{Object.assign(env,previous);setStorageForTests();await database?.stop();});
beforeEach(async()=>{
 for(const model of Object.values(mongoose.models))await model.deleteMany({});
 env.checkoutEnabled=true;storage=createMemoryStorage();setStorageForTests(storage);
 const category=await Category.create({name:'Fixture category',slug:'fixture-category'});
 product=await Product.create({name:'Fixture product',slug:'fixture-product',description:'Isolated test',categoryId:category._id,mainImageKey:'fixture/item.webp',galleryKeys:['fixture/item.webp'],visibility:'public',status:'ready',pricePiastres:12000,priceApproved:true,inventory:{mode:'tracked',quantity:5,approved:true,available:true}});
 await addCartItem(owner,{productId:String(product._id),quantity:1});
});
async function prepared(overrides={}){const input={checkoutKey:randomUUID(),paymentMethod:'instapay',governorate:'cairo',...overrides},quote=await prepareCheckout(owner,input);const payment=await prepareCheckoutPayment(owner,input.checkoutKey,quote.fingerprint,quote.paymentGroups);return {...input,quote,payment};}
async function proof(value,who=owner){const signed=await signUpload(who,{purpose:'payment_proof',checkoutKey:value.checkoutKey,...(value.manualPaymentFingerprint ? {manualPaymentFingerprint:value.manualPaymentFingerprint} : {}),mimeType:'image/png',sizeBytes:png.length});const row=await Upload.findById(signed.upload.id).select('+temporaryKey');storage.put(row.temporaryKey,png);await completeUpload(row._id,who);return String(row._id);}
const request=value=>({checkoutKey:value.checkoutKey,paymentMethod:value.paymentMethod,customer,...(value.discountCode?{discountCode:value.discountCode}:{})});

test('candidate checks are read-only across minimum boundaries and preserve the exact owned base', async () => {
 const userId = new mongoose.Types.ObjectId();
 await DiscountCode.create({code:'STAGE10',name:'Fixture account code',active:true,kind:'percentage',value:1000,minimumSubtotalPiastres:400000,authenticatedOnly:true});
 const input = {checkoutKey:randomUUID(),paymentMethod:'instapay',governorate:'cairo'};
 await addCartItem(other,{productId:String(product._id),quantity:1});
 for (const amount of [399999, 400000, 400001]) {
   await Product.updateOne({_id:product._id},{$set:{pricePiastres:amount}});
   const initial = {...input,checkoutKey:randomUUID()};
   const quote = await prepareCheckout(owner, initial);
   const payment = await prepareCheckoutPayment(owner, initial.checkoutKey, quote.fingerprint, quote.paymentGroups);
   const base = {fingerprint:quote.fingerprint,quoteSequence:quote.quoteSequence};
   const candidate = {...initial,discountCode:'stage10',base};
   const guest = await validateCheckoutDiscount(owner,candidate);
   assert.equal(guest.rejection.code,'DISCOUNT_ACCOUNT_REQUIRED');
   assert.equal(guest.rejection.baseVerified,true);
   assert.equal((await validateCheckoutDiscount(other,candidate)).rejection.baseVerified,false);
   const checked = await validateCheckoutDiscount(owner,candidate,userId);
   if (amount < 400000) assert.deepEqual(checked.rejection, {code:'DISCOUNT_MINIMUM',message:'The cart does not meet this code’s minimum subtotal.',baseVerified:true,minimumSubtotalPiastres:400000,qualifyingSubtotalPiastres:amount});
   else {
     assert.equal(checked.code,'STAGE10');
     assert.equal(checked.totals.discountPiastres,40000);
     assert.equal(checked.totals.totalPiastres,amount-40000);
     assert.notEqual(checked.fingerprint,quote.fingerprint);
   }
   const persisted = await ownedCheckoutPayment(owner,initial.checkoutKey);
   assert.equal(persisted.quoteSequence,base.quoteSequence);
   assert.equal(persisted.fingerprint,base.fingerprint);
   assert.equal(persisted.payment.reference,payment.reference);
   assert.equal(await DiscountRedemption.countDocuments(),0);
   assert.equal(await Order.countDocuments(),0);
 }
});

test('candidate acceptance has an authoritative sequence fence, reprices and cannot replace existing evidence', async () => {
 const first = await prepared();
 const id = await proof(first);
 await submitCheckoutPaymentProof(owner,first.checkoutKey,{uploadId:id,senderName:'Fixture Sender'});
 await DiscountCode.create({code:'STAGEFIXED',name:'Fixture fixed code',active:true,kind:'fixed',value:12000});
 const candidate = {...first,discountCode:'STAGEFIXED'};
 assert.equal((await validateCheckoutDiscount(owner,candidate)).totals.totalPiastres,0);
 await assert.rejects(prepareCheckout(owner,candidate),error=>error.code==='CHECKOUT_PAYMENT_CHANGED');
 await assert.rejects(cancelCheckoutPayment(owner,first.checkoutKey),error=>error.code==='CHECKOUT_PAYMENT_REVIEW_REQUIRED');
 assert.equal(String((await ownedCheckoutPayment(owner,first.checkoutKey)).payment.proofId),id);
 const otherKey = {...candidate,checkoutKey:randomUUID(),discountCode:undefined};
 const before = await prepareCheckout(owner,otherKey);
 await prepareCheckout(owner,{...otherKey,paymentMethod:'cod'});
 await assert.rejects(prepareCheckout(owner,{...otherKey,discountCode:'STAGEFIXED',expectedQuoteSequence:before.quoteSequence}),error=>error.code==='CHECKOUT_QUOTE_SUPERSEDED');
 await Product.updateOne({_id:product._id},{$set:{pricePiastres:13000}});
 const after = await prepareCheckout(owner,{...otherKey,discountCode:'STAGEFIXED'});
 assert.equal(after.totals.totalPiastres,1000);
});

test('candidate checks retain the released promotion restrictions and usage rules', async () => {
 const userId = new mongoose.Types.ObjectId();
 const otherId = new mongoose.Types.ObjectId();
 const input = {checkoutKey:randomUUID(),paymentMethod:'cod',governorate:'cairo'};
 const codes = [
   ['BAD!',{},'DISCOUNT_INVALID'],
   ['UNKNOWN',{},'DISCOUNT_UNAVAILABLE'],
   ['INACTIVE',{active:false},'DISCOUNT_UNAVAILABLE'],
   ['EXPIRED',{endsAt:new Date(0)},'DISCOUNT_UNAVAILABLE'],
   ['EXHAUSTED',{usageLimit:1,usedCount:1},'DISCOUNT_UNAVAILABLE'],
   ['PRODUCT',{productIds:[otherId]},'DISCOUNT_INELIGIBLE'],
   ['CATEGORY',{categoryIds:[otherId]},'DISCOUNT_INELIGIBLE'],
   ['PERUSER',{authenticatedOnly:true,perCustomerLimit:1},'DISCOUNT_UNAVAILABLE'],
 ];
 for (const [code,options,expected] of codes) {
   if (!['BAD!','UNKNOWN'].includes(code)) {
     const row = await DiscountCode.create({code,name:'Fixture restriction',active:true,kind:'fixed',value:100,...options});
     if (code==='PERUSER') await DiscountRedemption.create({orderId:otherId,discountId:row._id,userId,amountPiastres:100});
   }
   const result = await validateCheckoutDiscount(owner,{...input,discountCode:code},userId);
   assert.equal(result.rejection.code,expected);
   if (code==='PERUSER') assert.match(result.rejection.message,/usage limit/);
 }
 assert.equal(await CheckoutIntent.countDocuments(),0);
 assert.equal(await DiscountRedemption.countDocuments(),1);
});

test('two accepted candidates competing for one redemption commit exactly one idempotent order', async () => {
 const discount = await DiscountCode.create({code:'ONEUSE',name:'Disposable single-use promotion',active:true,kind:'fixed',value:100,usageLimit:1});
 await addCartItem(other,{productId:String(product._id),quantity:1});
 const owners = [owner,other];
 const inputs = owners.map(() => ({checkoutKey:randomUUID(),paymentMethod:'cod',governorate:'cairo',discountCode:discount.code}));
 for (const [index, who] of owners.entries()) {
   const candidate = await validateCheckoutDiscount(who,inputs[index]);
   assert.equal(candidate.totals.discountPiastres,100);
   await prepareCheckout(who,inputs[index]);
 }
 const orders = await Promise.allSettled(owners.map((who,index)=>placeOrder(who,request(inputs[index]))));
 const winner = orders.findIndex(result=>result.status==='fulfilled');
 assert.notEqual(winner,-1);
 assert.equal(orders[1-winner].status,'rejected');
 const retry = await placeOrder(owners[winner],request(inputs[winner]));
 assert.equal(retry.id,orders[winner].value.id);
 assert.equal(await Order.countDocuments(),1);
 assert.equal(await DiscountRedemption.countDocuments({discountId:discount._id}),1);
 assert.equal((await DiscountCode.findById(discount._id)).usedCount,1);
});

test('durable payment intent snapshots authoritative amount, destination and allocation without stock reservation',async()=>{
 const value=await prepared();assert.equal(value.payment.amountPiastres,12000);assert.equal(value.payment.destination,approvedInstaPayDestination);
 assert.deepEqual((await ownedCheckoutPayment(owner,value.checkoutKey)).payment.allocations,[{scope:'merchandise',amountPiastres:12000}]);
 assert.equal((await Product.findById(product._id)).inventory.quantity,5);
 assert.deepEqual(await prepareCheckoutPayment(owner,value.checkoutKey,value.quote.fingerprint,value.quote.paymentGroups),value.payment);
 await assert.rejects(ownedCheckoutPayment(other,value.checkoutKey),error=>error.code==='CHECKOUT_PAYMENT_NOT_FOUND');
 await assert.rejects(prepareCheckoutPayment(owner,value.checkoutKey,value.quote.fingerprint,[{id:'engraving',amountPiastres:1,method:'instapay'}]));
});

test('merchandise quote and prepared transfer do not require destination; final order still validates it',async()=>{
 const value=await prepared({governorate:undefined});
 assert.equal(value.payment.amountPiastres,12000);
 assert.equal(value.quote.totals.shippingPiastres,null);
 const changedAddress=await prepareCheckout(owner,{checkoutKey:value.checkoutKey,paymentMethod:'instapay',governorate:'alexandria'});
 assert.equal(changedAddress.fingerprint,value.quote.fingerprint);
 assert.equal(changedAddress.payment.reference,value.payment.reference);
 const id=await proof(value);await submitCheckoutPaymentProof(owner,value.checkoutKey,{uploadId:id,senderName:'Fixture Sender'});
 await assert.rejects(placeOrder(owner,{...request(value),customer:{...customer,governorate:'not-a-governorate'}}));
 const accepted=await placeOrder(owner,request(value));
 assert.equal(accepted.paymentState,'awaiting_verification');
 assert.equal(accepted.totals.totalPiastres,12000);
});
test('private proof validates sender, exact reference, completion and owner; repeated submission is immutable',async()=>{
 const value=await prepared(),id=await proof(value),second=await prepared();
 await assert.rejects(submitCheckoutPaymentProof(owner,value.checkoutKey,{uploadId:id,senderName:'x'}));
 await assert.rejects(submitCheckoutPaymentProof(other,value.checkoutKey,{uploadId:id,senderName:'Fixture Sender'}));
 await assert.rejects(submitCheckoutPaymentProof(owner,second.checkoutKey,{uploadId:id,senderName:'Fixture Sender'}));
 await assert.rejects(openPrivateUpload(id,other));
 const body={uploadId:id,senderName:'Fixture Sender'},saved=await submitCheckoutPaymentProof(owner,value.checkoutKey,body);
 assert.equal(saved.proofReceived,true);assert.deepEqual(await submitCheckoutPaymentProof(owner,value.checkoutKey,body),saved);
 await assert.rejects(submitCheckoutPaymentProof(owner,value.checkoutKey,{...body,senderName:'Other Sender'}));
 await assert.rejects(cancelCheckoutPayment(owner,value.checkoutKey));
});
test('order acceptance retains proof atomically, stays awaiting verification and retries return the same order',async()=>{
 const value=await prepared(),id=await proof(value);await submitCheckoutPaymentProof(owner,value.checkoutKey,{uploadId:id,senderName:'Fixture Sender'});
 const [a,b]=await Promise.all([placeOrder(owner,request(value)),placeOrder(owner,request(value))]);
 assert.equal(a.id,b.id);assert.equal(await Order.countDocuments(),1);assert.equal(a.paymentState,'awaiting_verification');assert.equal(await OrderSettlement.countDocuments(),0);
 assert.equal(String((await Upload.findById(id)).orderId),a.id);
 await assert.rejects(cancelCheckoutPayment(owner,value.checkoutKey),error=>error.code==='CHECKOUT_PAYMENT_REVIEW_REQUIRED');
 assert.equal(String((await findOwnedCheckoutSubmission(value.checkoutKey,owner))._id),a.id);
 await assert.rejects(placeOrder(owner,{...request(value),customer:{...customer,name:'Changed sender'}}),error=>error.code==='IDEMPOTENCY_CONFLICT');
});
test('expired instructions suppress destination; expired or changed checkout keeps evidence for reconciliation',async()=>{
 const value=await prepared(),id=await proof(value);
 await CheckoutIntent.updateOne({owner,checkoutKey:value.checkoutKey},{$set:{'payment.expiresAt':new Date(Date.now()-1)}});
 assert.equal(presentCheckoutPayment(await ownedCheckoutPayment(owner,value.checkoutKey),{actionable:true}).destination,undefined);
 await assert.rejects(signUpload(owner,{purpose:'payment_proof',checkoutKey:value.checkoutKey,mimeType:'image/png',sizeBytes:png.length}));
 await submitCheckoutPaymentProof(owner,value.checkoutKey,{uploadId:id,senderName:'Fixture Sender'});
 await assert.rejects(placeOrder(owner,request(value)),error=>error.code==='CHECKOUT_PAYMENT_REVIEW_REQUIRED');
 assert.equal((await Upload.findById(id)).state,'retained');assert.equal(await Order.countDocuments(),0);
});
test('price and cart changes do not replace a possible transfer or destroy uploaded evidence',async()=>{
 const value=await prepared(),id=await proof(value);await submitCheckoutPaymentProof(owner,value.checkoutKey,{uploadId:id,senderName:'Fixture Sender'});
 await Product.updateOne({_id:product._id},{$set:{pricePiastres:13000}});
 await assert.rejects(prepareCheckout(owner,value),error=>error.code==='CHECKOUT_PAYMENT_CHANGED');
 await assert.rejects(placeOrder(owner,request(value)),error=>error.code==='CHECKOUT_PAYMENT_REVIEW_REQUIRED');
 assert.equal((await ownedCheckoutPayment(owner,value.checkoutKey)).payment.amountPiastres,12000);
 assert.equal((await Upload.findById(id)).state,'retained');
});
test('missing proof cannot place a prepared InstaPay order; explicit no-transfer cancellation allows a new COD checkout',async()=>{
 const value=await prepared();await assert.rejects(placeOrder(owner,request(value)),error=>error.code==='CHECKOUT_PAYMENT_REVIEW_REQUIRED');
 await cancelCheckoutPayment(owner,value.checkoutKey);assert.deepEqual(await cancelCheckoutPayment(owner,value.checkoutKey),{cancelled:true});await assert.rejects(prepareCheckout(owner,value));
 const cod={checkoutKey:randomUUID(),paymentMethod:'cod',governorate:'cairo'};await prepareCheckout(owner,cod);
 const accepted=await placeOrder(owner,request(cod));assert.equal(accepted.paymentState,'unpaid');assert.equal(accepted.paymentMethod,'cod');
});
test('expired file and changed cart are rejected without replacing the original transfer reference',async()=>{
 const value=await prepared(),id=await proof(value);
 await Upload.updateOne({_id:id},{$set:{expiresAt:new Date(Date.now()-1)}});
 await assert.rejects(submitCheckoutPaymentProof(owner,value.checkoutKey,{uploadId:id,senderName:'Fixture Sender'}),error=>error.code==='INVALID_PAYMENT_PROOF');
 const valid=await proof(value);await submitCheckoutPaymentProof(owner,value.checkoutKey,{uploadId:valid,senderName:'Fixture Sender'});
 await addCartItem(owner,{productId:String(product._id),quantity:1});
 await assert.rejects(placeOrder(owner,request(value)),error=>error.code==='CHECKOUT_PAYMENT_REVIEW_REQUIRED');
 assert.equal((await ownedCheckoutPayment(owner,value.checkoutKey)).payment.amountPiastres,12000);
});
test('failed acceptance rolls back stock and proof binding; the same reference remains recoverable',async()=>{
 const value=await prepared(),id=await proof(value);await submitCheckoutPaymentProof(owner,value.checkoutKey,{uploadId:id,senderName:'Fixture Sender'});
 const save=Order.prototype.save;Order.prototype.save=async function(){throw Error('Synthetic order save outage');};
 try{await assert.rejects(placeOrder(owner,request(value)),/Synthetic order save outage/);}finally{Order.prototype.save=save;}
 assert.equal((await Product.findById(product._id)).inventory.quantity,5);
 assert.equal((await Upload.findById(id)).orderId,undefined);
 assert.equal((await Upload.findById(id)).state,'retained');assert.equal(await Order.countDocuments(),0);
 const accepted=await placeOrder(owner,request(value));assert.equal(accepted.paymentState,'awaiting_verification');
});
async function addEngraving(actor, pricePiastres = 10000) {
 Object.assign(env,{engravingEnabled:true,engravingConfigurationEnabled:true});
 const config=await publishConfiguration({...INITIAL_ENGRAVING_TYPES[0],pricePiastres,status:'active',assetsApproved:true,fontIds:FONT_REGISTRY.map(font=>font.id),iconIds:[ICON_REGISTRY[0].id],placements:[{id:'front',label:'Front',status:'active',displayOrder:0}]},0,actor);
 const itemKey=randomUUID(),signed=await signUpload(owner,{purpose:'engraving_service',ownerContext:commerceOwnerContext(owner),engravingItemKey:itemKey,fieldKey:'surface_photo',mimeType:'image/png',sizeBytes:png.length});
 const image=await Upload.findById(signed.upload.id).select('+temporaryKey');storage.put(image.temporaryKey,png);await completeUpload(image._id,owner);const surface=String(image._id);
 const spec={contractVersion:'engraving-spec-v2',itemKey,typeId:INITIAL_ENGRAVING_TYPES[0].typeId,configurationVersion:config.version,description:'',placement:{kind:'help'},surfacePhotoUploadId:surface,itemPhotoUploadIds:[],design:{version:'visual-engraving-v1',surface:{assetId:surface,aspectRatio:1},layers:[{id:'text',type:'text',text:'Fixture',fontId:FONT_REGISTRY.find(font=>font.language==='en').id,color:'black',x:.5,y:.5,width:.3,aspectRatio:3,rotation:120}]},specialRequests:''};
 await addCartItem(owner,{kind:'engraving_service_v2',operationKey:randomUUID(),quantity:1,specification:spec,reviewFingerprint:(await engravingQuote(spec,owner)).reviewFingerprint});
}

for (const [mode, expected] of [
 ['mixed', [12000, 10000]], ['discounted mixed', [10800, 9000]], ['standalone', [10000]],
 ['discounted standalone', [9000]], ['restricted merchandise free', [0, 10000]],
]) test(`manual ${mode} engraving verifies one actual transfer`, async () => {
 const standalone = mode.endsWith('standalone');
 if (standalone) await removeCartItem(owner, (await readCart(owner)).items[0].id);
 const actor = { _id: new mongoose.Types.ObjectId(), role: 'admin' };
 await addEngraving(actor);
 const discounted = mode.startsWith('discounted') || mode === 'restricted merchandise free';
 if (discounted) await DiscountCode.create({ code: 'ISOLATED', name: 'Isolated discount', active: true, kind: 'percentage',
   value: mode === 'restricted merchandise free' ? 10000 : 1000,
   ...(mode === 'restricted merchandise free' ? { productIds: [product._id] } : {}) });
 const amount = expected.reduce((sum, part) => sum + part, 0);
 const value = { checkoutKey: randomUUID(), paymentMethod: 'instapay', governorate: 'cairo', manualPaymentVersion: 2, ...(discounted ? { discountCode: 'ISOLATED' } : {}) };
 const quote = await previewManualCheckout(owner, value);
 assert.equal(quote.totals.totalPiastres, amount);
 const id = await proof({ ...value, manualPaymentFingerprint: quote.fingerprint });
 const accepted = await placeOrder(owner, { ...request(value), paymentProofId: id,
   manualCheckout: { version: 2, fingerprint: quote.fingerprint, senderName: 'Fixture Sender' } });
 assert.equal(accepted.checkoutPayment.amountPiastres, amount);
 assert.deepEqual(accepted.paymentObligations.map(group => group.amountPiastres), expected);
 assert.equal(accepted.lines.find(line => line.kind === 'engraving_service_v2').engraving.layers[0].rotation, 120);
 const operation = { action: 'collection', revision: 0, scope: 'checkout', method: 'instapay', amountPiastres: amount,
   reference: 'ISOLATED-TRANSFER-1', operationKey: randomUUID(), reconciled: true, reason: 'Isolated receiving account reconciliation' };
 const result = await mutateOrderAccounting(accepted.id, null, operation, actor);
 assert.equal(result.paymentState, 'paid');
 await mutateOrderAccounting(accepted.id, null, operation, actor);
 assert.equal(await OrderSettlement.countDocuments(), 1);
 const entries = await OrderSettlement.find({ orderId: accepted.id }).lean();
 const row = await Order.findById(accepted.id).lean();
 assert.equal(accountingSummary(row, entries).outstandingPiastres, 0);
 await assert.rejects(mutateOrderAccounting(accepted.id, null, { ...operation, revision: row.revision, operationKey: randomUUID() }, actor));
 if (mode === 'discounted mixed') {
   assert.deepEqual(entries[0].allocations.map(part => [part.scope, part.amountPiastres]), [['merchandise', 10800], ['engraving', 9000]]);
   const refunded = await mutateOrderAccounting(accepted.id, null, { action: 'refund', revision: row.revision, scope: 'engraving',
     amountPiastres: 1001, method: 'instapay', reference: 'ISOLATED-REFUND-1', refundOf: String(entries[0]._id),
     reducePayable: true, reconciled: true, reason: 'Isolated partial engraving refund', operationKey: randomUUID() }, actor);
   assert.equal(refunded.financialSummary.outstandingPiastres, 0);
   assert.equal(refunded.financialSummary.refundedPiastres, 1001);
   assert.deepEqual(refunded.financialSummary.groups.map(group => group.payablePiastres), [10800, 7999]);
 }
});

test('an already issued legacy discounted transfer retains its original amount and allocation', async () => {
 const actor = { _id: new mongoose.Types.ObjectId(), role: 'admin' };
 await addEngraving(actor);
 await DiscountCode.create({ code: 'LEGACYTEN', name: 'Legacy discount', active: true, kind: 'percentage', value: 1000 });
 const input = { checkoutKey: randomUUID(), paymentMethod: 'instapay', governorate: 'cairo', discountCode: 'LEGACYTEN' };
 const legacy = await checkoutQuote(owner, input, { legacyPromotions: true });
 await CheckoutIntent.create({ owner, checkoutKey: input.checkoutKey, state: 'open', paymentMethod: 'instapay',
   fingerprint: legacy.fingerprint, quote: legacy.totals, quoteSequence: 1, expiresAt: new Date(Date.now() + 600000) });
 const issued = await prepareCheckoutPayment(owner, input.checkoutKey, legacy.fingerprint, legacy.paymentGroups);
 await CheckoutIntent.updateOne({ owner, checkoutKey: input.checkoutKey }, { $unset: { 'payment.confirmedPriceDiscounts': 1 } });
 assert.equal(issued.amountPiastres, 20800);
 assert.equal((await previewManualCheckout(owner, { ...input, manualPaymentVersion: 2 })).totals.totalPiastres, 19800);
 assert.equal((await prepareCheckout(owner, input)).payment.reference, issued.reference);
 const uploadId = await proof(input);
 await submitCheckoutPaymentProof(owner, input.checkoutKey, { uploadId, senderName: 'Fixture Sender' });
 const order = await placeOrder(owner, request(input));
 assert.equal(order.checkoutPayment.reference, issued.reference);
 assert.equal(order.totals.totalPiastres, 20800);
 assert.deepEqual(order.paymentObligations.map(group => group.amountPiastres), [10800, 10000]);
});

test('v12.2.2 mixed order freezes the EGP 4,160 subtotal, 416 discount and 3,744 transfer', async () => {
 const settings = { ...env };
 const actor = { _id: new mongoose.Types.ObjectId(), role: 'admin' };
 Object.assign(env, { giftBoxBuilderBackendEnabled: true, giftBoxDirectCommerceEnabled: true,
   signatureExpandedExtrasEnabled: true, signaturePendingExtrasEnabled: true, signaturePendingHoldMinutes: 1440 });
 try {
   await removeCartItem(owner, (await readCart(owner)).items[0].id);
   await Product.updateOne({ _id: product._id }, { $set: { commercialCollection: 'signature', pricePiastres: 200000 } });
   const base = { categoryId: product.categoryId, visibility: 'public', status: 'ready', commercialCollection: 'other',
     mainImageKey: 'fixture/extra.webp', galleryKeys: ['fixture/extra.webp'],
     inventory: { mode: 'tracked', quantity: 5, approved: true, available: true } };
   const extra = await Product.create({ ...base, name: 'Priced fixture extra', slug: 'priced-fixture-extra', priceApproved: true, pricePiastres: 66000 });
   const pending = await Product.create({ ...base, name: 'Pending fixture extra', slug: 'pending-fixture-extra', priceApproved: false, pricePiastres: null });
   await saveAddOnSettings({ expectedRevision: 0, maxPerBox: 5, items: [], expanded: {
     scope: 'all_other', categoryIds: [], excludedCategoryIds: [], excludedProductIds: [], pendingPrice: true,
   } }, actor);
   await addCartItem(owner, { productId: String(product._id), quantity: 1, addOns: [
     { kind: 'product', id: String(extra._id), quantity: 1 },
     { kind: 'product', id: String(pending._id), quantity: 2, priceState: 'pending' },
   ] });
   await GiftBoxComponentSetting.createCollection();
   await GiftBoxComponentSetting.createIndexes();
   await seedGiftCartSettings(actor._id);
   await GiftBoxComponentSetting.updateOne({ componentId: 'box-2' }, { $set: { pricePiastres: 41000 } });
   await setGiftBoxCheckoutPoliciesForDisposableTest([giftCartPolicy()]);
   await addCartItem(owner, giftCartInput());
   await addEngraving(actor, 30000);
   await DiscountCode.create({ code: 'MIXED122', name: 'Mixed fixture 10%', active: true, kind: 'percentage',
     value: 1000, minimumSubtotalPiastres: 400000, usageLimit: 1 });
   const input = { checkoutKey: randomUUID(), paymentMethod: 'instapay', governorate: 'cairo',
     discountCode: 'MIXED122', manualPaymentVersion: 2 };
   const quote = await previewManualCheckout(owner, input);
   const amounts = ({ subtotalPiastres, discountPiastres, shippingPiastres, totalPiastres }) =>
     [subtotalPiastres, discountPiastres, shippingPiastres, totalPiastres];
   assert.deepEqual(amounts(quote.totals), [416000, 41600, null, 374400]);
   const uploadId = await proof({ ...input, manualPaymentFingerprint: quote.fingerprint });
   const order = await placeOrder(owner, { ...request(input), paymentProofId: uploadId, pendingExtrasAcknowledgedFingerprint: quote.fingerprint,
     manualCheckout: { version: 2, fingerprint: quote.fingerprint, senderName: 'Fixture Sender' } });
   assert.equal(order.paymentState, 'awaiting_verification');
   assert.deepEqual(order.lines.map(line => line.lineTotalPiastres), [266000, 120000, 30000]);
   assert.deepEqual(amounts(order.totals), [416000, 41600, null, 374400]);
   assert.deepEqual(order.paymentObligations.map(group => group.amountPiastres), [347400, 27000]);
   assert.equal((await DiscountRedemption.findOne()).amountPiastres, 41600);
   const action = async command => {
     const current = await Order.findById(order.id).lean();
     return mutateOrderAccounting(order.id, null, { revision: current.revision, operationKey: randomUUID(),
       reason: 'Isolated order reconciliation', ...command }, actor);
   };
   await action({ action: 'collection', scope: 'checkout', method: 'instapay', amountPiastres: 374400,
     reference: 'FIXTURE-416-TRANSFER', reconciled: true });
   const saved = await Order.findById(order.id).lean();
   const chargeId = saved.charges.find(charge => charge.kind === 'pending_merchandise').id;
   await action({ action: 'pending_offer', chargeId, unitPricePiastres: 12345, collectionMethod: 'cod' });
   await action({ action: 'pending_accept', chargeId, quotationVersion: 1, customerConfirmed: true });
   await action({ action: 'quote_charge', chargeId: 'shipping', pricing: 'quoted', amountPiastres: 5250, collectionMethod: 'cod' });
   const settled = await action({ action: 'accept_charge', chargeId: 'shipping', accepted: true, customerConfirmed: true, method: 'cod' });
   assert.equal(settled.engravingDiscountPiastres, 3000);
   assert.equal(settled.financialSummary.outstandingPiastres, 29940);
   assert.deepEqual(settled.financialSummary.groups.map(group => group.outstandingPiastres), [0, 0]);
   assert.deepEqual(amounts(settled.totals), [416000, 41600, null, 374400]);
   const productLine = presentOrder(settled).lines[0];
   assert.deepEqual(productLine.addOnItems.find(item => item.priceState === 'pending').resolution,
     { state: 'accepted', unitPricePiastres: 12345 });
 } finally {
   await setGiftBoxCheckoutPoliciesForDisposableTest([]);
   Object.assign(env, settings);
 }
});

test('ordinary COD switch retains issued instructions, supports re-entry and cannot bypass possible-transfer reconciliation', async () => {
 const value=await prepared();
 const cod={checkoutKey:value.checkoutKey,paymentMethod:'cod'};
 const quote=await prepareCheckout(owner,cod);
 assert.equal(quote.payment,undefined);
 const retained=await ownedCheckoutPayment(owner,value.checkoutKey);
 assert.equal(retained.payment.reference,value.payment.reference);
 assert.equal(retained.payment.amountPiastres,12000);
 assert.equal(presentCheckoutPayment(retained,{actionable:true}).destination,undefined);
 await assert.rejects(prepareCheckoutPayment(owner,value.checkoutKey,value.quote.fingerprint,value.quote.paymentGroups));
 const again=await prepareCheckout(owner,value);
 assert.equal(again.payment.reference,value.payment.reference);
 await prepareCheckout(owner,cod);
 const accepted=await placeOrder(owner,request(cod));
 assert.equal(accepted.paymentMethod,'cod');assert.equal(accepted.paymentState,'unpaid');
 assert.equal(await OrderSettlement.countDocuments(),0);
 const stored=await Order.findById(accepted.id).lean();
 assert.ok(stored.history.some(entry=>entry.event==='checkout_transfer_instructions_retained'));
 assert.equal(String((await ownedCheckoutPayment(owner,value.checkoutKey)).orderId),accepted.id);
 assert.equal((await placeOrder(owner,request(cod))).id,accepted.id);
 await Order.updateOne({_id:stored._id},{$set:{fulfillmentState:'out_for_delivery'}});
 const actor={_id:new mongoose.Types.ObjectId(),role:'admin'};
 const collection={revision:0,operationKey:randomUUID(),action:'collection',scope:'merchandise',amountPiastres:12000,method:'cod',reference:'fixture-cash',reason:'Isolated collection review',reconciled:true};
 await assert.rejects(mutateOrderAccounting(accepted.id,owner,collection,actor),error=>error.code==='ACCOUNTING_REVIEW_REQUIRED');
 assert.equal(await OrderSettlement.countDocuments(),0);
});
test('a saved screenshot cannot be silently switched to COD and remains owner-bound',async()=>{
 const value=await prepared(),id=await proof(value);await submitCheckoutPaymentProof(owner,value.checkoutKey,{uploadId:id,senderName:'Fixture Sender'});
 await assert.rejects(prepareCheckout(owner,{checkoutKey:value.checkoutKey,paymentMethod:'cod'}),error=>error.code==='CHECKOUT_PAYMENT_REVIEW_REQUIRED');
 assert.equal((await ownedCheckoutPayment(owner,value.checkoutKey)).payment.proofId.toString(),id);
 assert.equal((await Upload.findById(id)).state,'retained');assert.equal(await OrderSettlement.countDocuments(),0);
});


test('expired unchanged reference revalidates the same obligation and preserves possible funds and proof',async()=>{
 const value=await prepared(),id=await proof(value);
 await submitCheckoutPaymentProof(owner,value.checkoutKey,{uploadId:id,senderName:'Fixture Sender'});
 const original=await ownedCheckoutPayment(owner,value.checkoutKey);
 const expired=new Date(Date.now()-1000);
 await CheckoutIntent.updateOne({owner,checkoutKey:value.checkoutKey},{$set:{expiresAt:expired,'payment.expiresAt':expired}});
 const renewed=await prepareCheckout(owner,value),stored=await ownedCheckoutPayment(owner,value.checkoutKey);
 assert.equal(renewed.payment.reference,value.payment.reference);
 assert.equal(renewed.payment.destination,value.payment.destination);
 assert.equal(renewed.payment.amountPiastres,value.payment.amountPiastres);
 assert.equal(renewed.payment.revalidated,true);assert.ok(new Date(stored.expiresAt)>new Date());
 assert.equal(String(stored.payment.proofId),id);
 assert.deepEqual(stored.payment.allocations,original.payment.allocations);
 assert.equal(new Date(stored.payment.firstExpiresAt).getTime(),expired.getTime());
 assert.equal(await CheckoutIntent.countDocuments(),1);
 const order=await placeOrder(owner,request(value));
 assert.equal(order.paymentState,'awaiting_verification');assert.equal(await OrderSettlement.countDocuments(),0);
});

test('revalidation without proof keeps the original reference and never assumes no transfer',async()=>{
 const value=await prepared();
 await CheckoutIntent.updateOne({owner,checkoutKey:value.checkoutKey},{$set:{expiresAt:new Date(Date.now()-1),'payment.expiresAt':new Date(Date.now()-1)}});
 const renewed=await prepareCheckout(owner,value);
 assert.equal(renewed.payment.reference,value.payment.reference);assert.equal(renewed.payment.proofReceived,false);
 await assert.rejects(placeOrder(owner,request(value)),error=>error.code==='CHECKOUT_PAYMENT_REVIEW_REQUIRED');
 await Product.updateOne({_id:product._id},{$set:{pricePiastres:13000}});
 await assert.rejects(prepareCheckout(owner,value),error=>error.code==='CHECKOUT_PAYMENT_CHANGED');
 assert.equal((await ownedCheckoutPayment(owner,value.checkoutKey)).payment.amountPiastres,12000);
});

test('a delayed earlier quote cannot overwrite a newer method, including concurrent first insertion',async()=>{
 const checkoutKey=randomUUID();
 const outcomes=await Promise.allSettled([
  prepareCheckout(owner,{checkoutKey,paymentMethod:'cod',quoteSequence:1}),
  prepareCheckout(owner,{checkoutKey,paymentMethod:'instapay',quoteSequence:2}),
 ]);
 assert.equal(outcomes[1].status,'fulfilled');
 const current=await CheckoutIntent.findOne({owner,checkoutKey});
 assert.equal(current.paymentMethod,'instapay');assert.equal(current.quoteSequence,2);
 await assert.rejects(prepareCheckout(owner,{checkoutKey,paymentMethod:'cod',quoteSequence:1}),error=>error.code==='CHECKOUT_QUOTE_SUPERSEDED');
 const again=await prepareCheckout(owner,{checkoutKey,paymentMethod:'instapay',quoteSequence:2});
 assert.equal(again.fingerprint,current.fingerprint);
 assert.equal(await CheckoutIntent.countDocuments(),1);
});

test('an unused expired quote can reprice but a consumed key cannot become a new purchase',async()=>{
 const checkoutKey=randomUUID();await prepareCheckout(owner,{checkoutKey,paymentMethod:'cod'});
 await CheckoutIntent.updateOne({owner,checkoutKey},{$set:{expiresAt:new Date(Date.now()-1)}});
 await Product.updateOne({_id:product._id},{$set:{pricePiastres:13000}});
 assert.equal((await prepareCheckout(owner,{checkoutKey,paymentMethod:'cod'})).totalPiastres,13000);
 const order=await placeOrder(owner,{checkoutKey,paymentMethod:'cod',customer});
 await addCartItem(owner,{productId:String(product._id),quantity:1});
 await assert.rejects(prepareCheckout(owner,{checkoutKey,paymentMethod:'cod'}),error=>error.code==='CHECKOUT_USED');
 assert.equal(String((await CheckoutIntent.findOne({owner,checkoutKey})).orderId),order.id);
 assert.equal((await prepareCheckout(owner,{checkoutKey:randomUUID(),paymentMethod:'cod'})).totalPiastres,13000);
});

test('the open-reference cap has a distinct reconciliation reason and preserves all history',async()=>{
 for(let index=0;index<10;index++)await prepared();
 const input={checkoutKey:randomUUID(),paymentMethod:'instapay'},quote=await prepareCheckout(owner,input);
 await assert.rejects(prepareCheckoutPayment(owner,input.checkoutKey,quote.fingerprint,quote.paymentGroups),error=>error.code==='CHECKOUT_REFERENCE_LIMIT');
 assert.equal(await CheckoutIntent.countDocuments({'payment.reference':{$exists:true}}),10);
});


test('a fully discounted checkout issues no transfer reference and needs no private proof',async()=>{
 await DiscountCode.create({code:'ZERO',name:'Isolated full discount',active:true,kind:'percentage',value:10000});
 const input={checkoutKey:randomUUID(),paymentMethod:'instapay',discountCode:'ZERO'};
 const quote=await prepareCheckout(owner,input);assert.equal(quote.totalPiastres,0);
 await assert.rejects(prepareCheckoutPayment(owner,input.checkoutKey,quote.fingerprint,quote.paymentGroups),error=>error.code==='CHECKOUT_PAYMENT_REVIEW_REQUIRED');
 assert.equal(await CheckoutIntent.countDocuments({'payment.reference':{$exists:true}}),0);
 const accepted=await placeOrder(owner,request(input));assert.equal(accepted.totals.totalPiastres,0);
 assert.equal(await Upload.countDocuments(),0);assert.equal(await OrderSettlement.countDocuments(),0);
 assert.equal((await placeOrder(owner,request(input))).id,accepted.id);
});


for(const member of [false,true])test(`changed 280 to 2410 requires explicit cancellation; member=${member}`,async()=>{
 const who=member?`user:${new mongoose.Types.ObjectId()}`:owner;
 if(member)await addCartItem(who,{productId:String(product._id),quantity:1});
 await Product.updateOne({_id:product._id},{$set:{pricePiastres:28000}});
 const checkoutKey=randomUUID(),input={checkoutKey,paymentMethod:'instapay'};
 const quote=await prepareCheckout(who,input),old=await prepareCheckoutPayment(who,checkoutKey,quote.fingerprint,quote.paymentGroups);assert.equal(old.amountPiastres,28000);
 await Product.updateOne({_id:product._id},{$set:{pricePiastres:241000}});
 await prepareCheckout(who,{checkoutKey,paymentMethod:'cod'});
 await assert.rejects(prepareCheckout(who,input),e=>e.code==='CHECKOUT_PAYMENT_CHANGED');
 assert.equal((await ownedCheckoutPayment(who,checkoutKey)).payment.state,'prepared');
 await cancelCheckoutPayment(who,checkoutKey);await cancelCheckoutPayment(who,checkoutKey);
 const stored=await ownedCheckoutPayment(who,checkoutKey);assert.equal(stored.payment.reference,old.reference);assert.equal(stored.payment.state,'cancelled_no_transfer');
 const next={checkoutKey:randomUUID(),paymentMethod:'instapay'},freshQuote=await prepareCheckout(who,next),fresh=await prepareCheckoutPayment(who,next.checkoutKey,freshQuote.fingerprint,freshQuote.paymentGroups);
 assert.equal(fresh.amountPiastres,241000);assert.notEqual(fresh.reference,old.reference);
 await DiscountCode.create({code:'RESTART',name:'Isolated changed discount',active:true,kind:'percentage',value:1000});
 await assert.rejects(prepareCheckout(who,{...next,discountCode:'RESTART'}),e=>e.code==='CHECKOUT_PAYMENT_CHANGED');
 assert.equal((await ownedCheckoutPayment(who,next.checkoutKey)).payment.reference,fresh.reference);assert.equal(await Order.countDocuments(),0);assert.equal(await OrderSettlement.countDocuments(),0);
});

for (const member of [false, true]) test(`cancelled legacy references do not block manual checkout for member=${member}`, async () => {
 const userId = member ? new mongoose.Types.ObjectId() : undefined;
 const checkoutOwner = userId ? `user:${userId}` : owner;
 if (member) await addCartItem(checkoutOwner, { productId: String(product._id), quantity: 1 });
 const line = (await readCart(checkoutOwner)).items[0];
 await DiscountCode.create({ code: 'LEGACYTEN', name: 'Fixture cart change', active: true, kind: 'percentage', value: 1000 });
 for (let index = 0; index < 10; index++) {
   await updateCartQuantity(checkoutOwner, line.id, 1 + index % 2);
   const value = { checkoutKey: randomUUID(), paymentMethod: 'instapay', governorate: 'cairo', ...(index % 2 ? { discountCode: 'LEGACYTEN' } : {}) };
   const quote = await prepareCheckout(checkoutOwner, value, userId);
   await prepareCheckoutPayment(checkoutOwner, value.checkoutKey, quote.fingerprint, quote.paymentGroups);
   await cancelCheckoutPayment(checkoutOwner, value.checkoutKey);
 }
 const legacy = { checkoutKey: randomUUID(), paymentMethod: 'instapay', governorate: 'cairo' };
 const legacyQuote = await prepareCheckout(checkoutOwner, legacy, userId);
 await assert.rejects(prepareCheckoutPayment(checkoutOwner, legacy.checkoutKey, legacyQuote.fingerprint, legacyQuote.paymentGroups), error => error.code === 'CHECKOUT_REFERENCE_LIMIT');
 assert.equal(await CheckoutIntent.countDocuments({ owner: checkoutOwner, state: 'open', 'payment.reference': { $exists: true } }), 10);
 const input = { ...legacy, checkoutKey: randomUUID() };
 const initialCount = await CheckoutIntent.countDocuments();
 for (let index = 0; index < 14; index++) {
   const quantity = 1 + index % 3;
   const discountCode = index % 2 ? 'LEGACYTEN' : undefined;
   await updateCartQuantity(checkoutOwner, line.id, quantity);
   const quote = await previewManualCheckout(checkoutOwner, { ...input, discountCode });
   assert.equal(quote.totals.totalPiastres, quantity * (discountCode ? 10800 : 12000));
 }
 assert.equal(await CheckoutIntent.countDocuments(), initialCount);
 assert.equal(await Order.countDocuments(), 0);
 await updateCartQuantity(checkoutOwner, line.id, 1);
 await Product.updateOne({ _id: product._id }, { $set: { pricePiastres: 25000 } });
 const quote = await previewManualCheckout(checkoutOwner, input);
 const signed = await signUpload(checkoutOwner, { purpose: 'payment_proof', checkoutKey: input.checkoutKey,
   manualPaymentFingerprint: quote.fingerprint, mimeType: 'image/png', sizeBytes: png.length });
 const row = await Upload.findById(signed.upload.id).select('+temporaryKey');
 storage.put(row.temporaryKey, png);
 await assert.rejects(completeUpload(row._id, other));
 await completeUpload(row._id, checkoutOwner);
 const submission = { ...request(input), paymentProofId: String(row._id), manualCheckout: {
   fingerprint: quote.fingerprint, senderName: 'Fixture Sender',
 } };
 await Product.updateOne({ _id: product._id }, { $set: { pricePiastres: 26000 } });
 await assert.rejects(placeOrder(checkoutOwner, submission), error => error.code === 'CHECKOUT_CHANGED');
 const changed = await previewManualCheckout(checkoutOwner, input);
 await assert.rejects(placeOrder(checkoutOwner, { ...submission, manualCheckout: { ...submission.manualCheckout, fingerprint: changed.fingerprint } }),
   error => error.code === 'INVALID_PAYMENT_PROOF');
 await Product.updateOne({ _id: product._id }, { $set: { pricePiastres: 25000 } });
 const crossKey = { ...input, checkoutKey: randomUUID() };
 const crossKeyQuote = await previewManualCheckout(checkoutOwner, crossKey, userId);
 await assert.rejects(placeOrder(checkoutOwner, { ...submission, checkoutKey: crossKey.checkoutKey,
   manualCheckout: { ...submission.manualCheckout, fingerprint: crossKeyQuote.fingerprint } }, userId),
   error => error.code === 'INVALID_PAYMENT_PROOF');
 await addCartItem(other, { productId: String(product._id), quantity: 1 });
 const otherQuote = await previewManualCheckout(other, input);
 await assert.rejects(placeOrder(other, { ...submission,
   manualCheckout: { ...submission.manualCheckout, fingerprint: otherQuote.fingerprint } }),
   error => error.code === 'INVALID_PAYMENT_PROOF');
 const [placed, concurrent] = await Promise.all([
   placeOrder(checkoutOwner, submission, userId),
   placeOrder(checkoutOwner, submission, userId),
 ]);
 assert.equal(concurrent.id, placed.id);
 assert.equal((await placeOrder(checkoutOwner, submission)).id, placed.id);
 const saved = await Order.findById(placed.id).lean();
 assert.equal(saved.paymentState, 'awaiting_verification');
 assert.equal(saved.checkoutPayment.reference, undefined);
 assert.equal(saved.checkoutPayment.amountPiastres, 25000);
 assert.equal(saved.proofHistory.length, 1);
 assert.equal(String(saved.proofHistory[0].uploadId), String(row._id));
 assert.equal(await CheckoutIntent.countDocuments({ 'payment.reference': { $exists: true } }), 10);
 assert.equal(await Order.countDocuments(), 1);
 assert.equal(String((await findOwnedCheckoutSubmission(input.checkoutKey, checkoutOwner))._id), placed.id);
 assert.equal(await findOwnedCheckoutSubmission(input.checkoutKey, other), null);
 const actor = { _id: new mongoose.Types.ObjectId(), role: 'admin' };
 const verified = await mutateOrderAccounting(placed.id, null, {
   action: 'collection', revision: saved.revision, scope: 'checkout', method: 'instapay',
   amountPiastres: 25000, reference: 'MANUAL-FIXTURE-VERIFIED', operationKey: randomUUID(),
   reconciled: true, reason: 'Isolated receiving account reconciliation',
 }, actor);
 assert.equal(verified.paymentState, 'paid');
});

test('manual COD and fully discounted InstaPay require no transfer proof', async () => {
 const cod = { checkoutKey: randomUUID(), paymentMethod: 'cod', governorate: 'cairo' };
 const cashPreview = await previewManualCheckout(owner, cod);
 const cashOrder = await placeOrder(owner, { ...request(cod), manualCheckout: { fingerprint: cashPreview.fingerprint } });
 assert.equal(cashOrder.paymentState, 'unpaid');
 assert.equal(cashOrder.checkoutPayment, undefined);
 await addCartItem(owner, { productId: String(product._id), quantity: 1 });
 await DiscountCode.create({ code: 'MANUALZERO', name: 'Isolated full discount', active: true, kind: 'percentage', value: 10000 });
 const payment = { ...cod, checkoutKey: randomUUID(), paymentMethod: 'instapay', discountCode: 'MANUALZERO' };
 const zero = await previewManualCheckout(owner, payment);
 const accepted = await placeOrder(owner, { ...request(payment), manualCheckout: { fingerprint: zero.fingerprint } });
 assert.equal(accepted.totals.totalPiastres, 0);
 assert.equal(accepted.checkoutPayment, undefined);
 assert.equal(await Upload.countDocuments(), 0);
 assert.equal(await CheckoutIntent.countDocuments({ 'payment.reference': { $exists: true } }), 0);
 assert.equal(await DiscountRedemption.countDocuments(), 1);
});

test('manual payment v2 keeps proof through equivalent delivery changes and snapshots the final request', async () => {
 const input = { checkoutKey: randomUUID(), paymentMethod: 'instapay', manualPaymentVersion: 2 };
 await ShippingConfig.create({ deliveryRules: {
   destinations: GOVERNORATES.map(area => area.id), tomorrow: true, scheduled: true, unavailableDates: [],
   preparationDays: 0, madeToOrderDays: 0, horizonDays: 30,
 } });
 const first = await previewManualCheckout(owner, input);
 assert.equal(first.destination, approvedInstaPayDestination);
 assert.equal(first.totals.shippingPiastres, null);
 const proofId = await proof({ ...input, manualPaymentFingerprint: first.fingerprint });
 const cairo = await previewManualCheckout(owner, { ...input, governorate: 'cairo' });
 const delivery = cairo.delivery.choices.find(choice => choice.method === 'tomorrow');
 const giza = await previewManualCheckout(owner, { ...input, governorate: 'giza', delivery });
 assert.equal(giza.fingerprint, first.fingerprint);
 await assert.rejects(previewManualCheckout(owner, { ...input, manualPaymentVersion: undefined }),
   error => error.code === 'GOVERNORATE_REQUIRED');
 await Product.updateOne({ _id: product._id }, { $set: { pricePiastres: 13000 } });
 const submission = { ...request(input), customer: { ...customer, governorate: 'giza', address: 'Final address fixture' },
   delivery, paymentProofId: proofId, manualCheckout: { version: 2, fingerprint: first.fingerprint, senderName: 'Fixture Sender' } };
 await assert.rejects(placeOrder(owner, submission), error => error.code === 'CHECKOUT_CHANGED');
 await Product.updateOne({ _id: product._id }, { $set: { pricePiastres: 12000 } });
 const [accepted, retry] = await Promise.all([placeOrder(owner, submission), placeOrder(owner, submission)]);
 assert.equal(accepted.id, retry.id);
 assert.equal(accepted.paymentState, 'awaiting_verification');
 const saved = await Order.findById(accepted.id).lean();
 assert.equal(saved.customer.governorate, 'giza');
 assert.equal(saved.customer.address, 'Final address fixture');
 assert.equal(saved.delivery.date, delivery.date);
 assert.equal(saved.paymentProofId.toString(), proofId);
 assert.equal(await CheckoutIntent.countDocuments({ 'payment.reference': { $exists: true } }), 0);
});

test('manual payment v2 suppresses transfer instructions until a restricted destination is confirmed', async () => {
 await ShippingConfig.create({ deliveryRules: {
   destinations: ['giza'], tomorrow: true, scheduled: true, unavailableDates: [],
   preparationDays: 0, madeToOrderDays: 0, horizonDays: 30,
 } });
 const input = { checkoutKey: randomUUID(), paymentMethod: 'instapay', manualPaymentVersion: 2 };
 const preview = await previewManualCheckout(owner, input);
 assert.equal(preview.transferRequiresDestination, true);
 assert.equal(preview.destination, null);
 await assert.rejects(previewManualCheckout(owner, { ...input, governorate: 'cairo' }),
   error => error.code === 'DELIVERY_DESTINATION_UNAVAILABLE');
 const allowed = await previewManualCheckout(owner, { ...input, governorate: 'giza' });
 assert.equal(allowed.destination, approvedInstaPayDestination);
 assert.equal(allowed.fingerprint, preview.fingerprint);
});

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
import { OrderSettlement } from '../src/models/OrderSettlement.js';
import { addCartItem } from '../src/commerce/cart.js';
import { prepareCheckout, validateCheckoutDiscount, placeOrder, findOwnedCheckoutSubmission } from '../src/commerce/orders.js';
import { prepareCheckoutPayment, submitCheckoutPaymentProof, ownedCheckoutPayment, cancelCheckoutPayment, presentCheckoutPayment } from '../src/commerce/checkout-payment.js';
import { approvedInstaPayDestination } from '../src/commerce/order-presentation.js';
import { signUpload, completeUpload, openPrivateUpload } from '../src/commerce/uploads.js';
import { createMemoryStorage, setStorageForTests } from '../src/commerce/storage.js';
import { initialPaymentGroups } from '../src/commerce/payment-groups.js';
import { publishConfiguration } from '../src/engraving/configuration.js';
import { engravingQuote } from '../src/engraving/pricing.js';
import { commerceOwnerContext } from '../src/commerce/ownership.js';
import { INITIAL_ENGRAVING_TYPES, FONT_REGISTRY, ICON_REGISTRY, UPFRONT_ENGRAVING_POLICY } from '../../shared/engraving/definitions.mjs';
import { mutateOrderAccounting, accountingSummary } from '../src/commerce/order-accounting.js';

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
async function proof(value,who=owner){const signed=await signUpload(who,{purpose:'payment_proof',checkoutKey:value.checkoutKey,mimeType:'image/png',sizeBytes:png.length});const row=await Upload.findById(signed.upload.id).select('+temporaryKey');storage.put(row.temporaryKey,png);await completeUpload(row._id,who);return String(row._id);}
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
for(const discounted of [false,true])test(`mixed checkout allocations reconcile one actual transfer once, discounted=${discounted}`,async()=>{
 const groups=initialPaymentGroups([{kind:'product',lineTotalPiastres:12000},{kind:'engraving_service_v2',lineTotalPiastres:10000}],{totalPiastres:20000},'instapay',UPFRONT_ENGRAVING_POLICY);
 assert.deepEqual(groups.map(group=>group.amountPiastres),[10000,10000]);
 const actor={_id:new mongoose.Types.ObjectId(),role:'admin'};
 Object.assign(env,{engravingEnabled:true,engravingConfigurationEnabled:true});
 const config=await publishConfiguration({...INITIAL_ENGRAVING_TYPES[0],pricePiastres:10000,status:'active',assetsApproved:true,fontIds:FONT_REGISTRY.map(font=>font.id),iconIds:[ICON_REGISTRY[0].id],placements:[{id:'front',label:'Front',status:'active',displayOrder:0}]},0,actor);
 const itemKey=randomUUID(),signed=await signUpload(owner,{purpose:'engraving_service',ownerContext:commerceOwnerContext(owner),engravingItemKey:itemKey,fieldKey:'surface_photo',mimeType:'image/png',sizeBytes:png.length});
 const image=await Upload.findById(signed.upload.id).select('+temporaryKey');storage.put(image.temporaryKey,png);await completeUpload(image._id,owner);const surface=String(image._id);
 const spec={contractVersion:'engraving-spec-v2',itemKey,typeId:INITIAL_ENGRAVING_TYPES[0].typeId,configurationVersion:config.version,description:'',placement:{kind:'help'},surfacePhotoUploadId:surface,itemPhotoUploadIds:[],design:{version:'visual-engraving-v1',surface:{assetId:surface,aspectRatio:1},layers:[{id:'text',type:'text',text:'Fixture',fontId:FONT_REGISTRY.find(font=>font.language==='en').id,color:'black',x:.5,y:.5,width:.3,aspectRatio:3,rotation:120}]},specialRequests:''};
 await addCartItem(owner,{kind:'engraving_service_v2',operationKey:randomUUID(),quantity:1,specification:spec,reviewFingerprint:(await engravingQuote(spec,owner)).reviewFingerprint});
 if(discounted)await DiscountCode.create({code:'ISOLATED',name:'Isolated full merchandise discount',active:true,kind:'percentage',value:10000});
 const value=await prepared(discounted?{discountCode:'ISOLATED'}:{}),id=await proof(value);await submitCheckoutPaymentProof(owner,value.checkoutKey,{uploadId:id,senderName:'Fixture Sender'});const accepted=await placeOrder(owner,request(value));
 assert.equal(accepted.checkoutPayment.amountPiastres,discounted?10000:22000);assert.equal(accepted.lines.find(line=>line.kind==='engraving_service_v2').engraving.layers[0].rotation,120);
 const operation={action:'collection',revision:0,scope:'checkout',method:'instapay',amountPiastres:discounted?10000:22000,reference:'ISOLATED-TRANSFER-1',operationKey:randomUUID(),reconciled:true,reason:'Isolated receiving account reconciliation'};
 const result=await mutateOrderAccounting(accepted.id,null,operation,actor);assert.equal(result.paymentState,'paid');
 await mutateOrderAccounting(accepted.id,null,operation,actor);assert.equal(await OrderSettlement.countDocuments(),1);
 const entries=await OrderSettlement.find({orderId:accepted.id}).lean(),row=await Order.findById(accepted.id).lean();assert.equal(accountingSummary(row,entries).outstandingPiastres,0);
 await assert.rejects(mutateOrderAccounting(accepted.id,null,{...operation,revision:row.revision,operationKey:randomUUID()},actor));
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

import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { api, headers, post } from './visual-engraving-fixture.js';

const coupon = 'STAGE10';
const amount = (page, value) => expect(page.locator('.commerce-total').getByText(value, { exact: true })).toBeVisible();
const transfer = (page, value) => expect(page.locator('.checkout-transfer-amount')).toContainText(value);
const place = page => page.getByRole('button', { name: 'Place Order', exact: true });
async function useLegacyCheckout(page) {
  // These cases exercise issued references through the cached pre-manual browser contract.
  await page.route('**/checkout/config', async route => {
    const response = await route.fetch();
    const body = await response.json();
    delete body.data.manualCheckout;
    await route.fulfill({ response, json: body });
  });
}
const apply = async (page, code) => {
  const input = page.getByRole('textbox', { name: 'Discount code', exact: true });
  if (!await input.isVisible()) await page.locator('.checkout-discount-editor > summary').click();
  await input.fill(code);
  const response = page.waitForResponse(r => r.url().endsWith('/checkout/discount-candidate') && r.request().postDataJSON().discountCode === code);
  await page.getByRole('button', { name: 'Apply code', exact: true }).click();
  return response;
};
async function json(response) {
  const { data, error } = await response.json();
  expect(response.ok(), JSON.stringify(error)).toBe(true);
  return data;
}

test('mixed minimum failures preserve verified checkout and a qualifying discount safely replaces an issued transfer', async ({ browser, page, context }) => {
  test.setTimeout(120000);
  await useLegacyCheckout(page);
  const external = route => ['127.0.0.1','localhost'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort();
  await context.route('http*/**', external);
  const admin = await browser.newContext();
  try {
    await json(await post(admin, '/auth/login', { email: 'admin@connected.example.test', password: 'isolated-fixture-password' }));
    const category = (await json(await admin.request.get(api + '/public/products/restart-241000'))).product.category;
    const products = {};
    for (const [slug, pricePiastres] of [['stage-signature',150000],['stage-eligible',400000],['stage-mixed',200000]]) {
      products[slug] = (await json(await post(admin, '/admin/products', {
        name:slug, slug, categoryId:category._id, visibility:'public', status:'ready', mainImageKey:'fixtures/audit.webp',
        galleryKeys:['fixtures/audit.webp'], commercialCollection:'signature', pricePiastres, priceApproved:true,
        inventory:{mode:'tracked',quantity:10,approved:true,available:true},
      }))).product._id;
    }
    await json(await post(admin, '/admin/commerce/discounts', { code:coupon, name:'Disposable account promotion',
      active:true, kind:'percentage', value:1000, minimumSubtotalPiastres:400000, authenticatedOnly:true,
      eligibilityMode:'restricted', itemFamilies:['signature'] }));
    const shippingUrl = api + '/admin/commerce/shipping';
    const shipping = await json(await admin.request.get(shippingUrl));
    await json(await admin.request.patch(shippingUrl, { headers:await headers(admin), data:{
      expectedRevision:shipping.configuration.revision, approved:false,
      deliveryRules:{sameDay:false,tomorrow:true,scheduled:true,cutoff:null,preparationDays:0,madeToOrderDays:0,horizonDays:7,destinations:['cairo'],unavailableDates:[]},
    } }));
    const fixture = await (await context.request.get(api.replace('/api/v1','') + '/__fixture/state', { headers:{'x-fixture-key':'connected-fixture-only'} })).json();
    const configuration = fixture.giftBoxV2.configuration;
    configuration.selection.giftCard = null;
    configuration.selection.items.find(item => item.componentId === 'rose-red').quantity = 5;
    const rose = configuration.placements.find(item => item.componentId === 'rose-red');
    for (const x of [.37,.39]) configuration.placements.push({ ...rose, instanceId:randomUUID(), x });
    const add = async slug => json(await post(context, '/commerce/cart/items', {productId:products[slug],quantity:1}));
    await add('stage-signature');
    await json(await post(context, '/commerce/cart/items', {kind:'gift_box_v2',configuration,quantity:1,operationKey:randomUUID()}));
    let key;
    const preparations = [];
    page.on('request', request => {
      if (request.url().endsWith('/checkout/quote')) key = request.postDataJSON().checkoutKey;
      if (request.url().endsWith('/checkout/payments') && request.method() === 'POST') preparations.push(request.postDataJSON().checkoutKey);
    });
    const owned = async id => json(await context.request.get(api + '/commerce/checkout/payments/' + id));
    await page.goto('/checkout');
    await page.getByLabel(/^Governorate/).selectOption('cairo');
    await amount(page, 'EGP 2,500.00');
    const guest = await json(await apply(page, coupon));
    expect(guest.rejection).toMatchObject({code:'DISCOUNT_ACCOUNT_REQUIRED',baseVerified:true});
    await expect(page.getByRole('link', {name:'Sign in to use this code'})).toBeVisible();
    await expect(page.getByRole('button', {name:'Remove code'})).toHaveCount(0);
    await amount(page, 'EGP 2,500.00');
    await expect(place(page)).toBeEnabled();
    await page.getByRole('link', {name:'Sign in to use this code'}).click();
    await page.getByLabel('Email Address').fill('bob@connected.example.test');
    await page.getByLabel('Password',{exact:true}).fill('isolated-fixture-password');
    await page.getByRole('button',{name:'Log In',exact:true}).click();
    await expect(page).toHaveURL(/\/checkout$/);
    await page.getByLabel(/^Governorate/).selectOption('cairo');
    await amount(page, 'EGP 2,500.00');
    const cod = await json(await apply(page, coupon));
    expect(cod.rejection).toMatchObject({ code:'DISCOUNT_MINIMUM', baseVerified:true, minimumSubtotalPiastres:400000, qualifyingSubtotalPiastres:150000 });
    await expect(page.getByRole('textbox',{name:'Discount code'})).toHaveAttribute('aria-invalid','true');
    await expect(place(page)).toBeEnabled();

    await page.getByLabel('Delivery option').selectOption('tomorrow');
    await page.getByRole('radio',{name:/InstaPay/}).check();
    await transfer(page, 'EGP 2,500.00');
    const mixedKey = key, mixed = await owned(key);
    expect((await json(await apply(page,coupon))).rejection.baseVerified).toBe(true);
    await transfer(page, 'EGP 2,500.00');
    expect(await owned(key)).toMatchObject({quoteSequence:mixed.quoteSequence,payment:{reference:mixed.payment.reference,amountPiastres:250000}});

    await add('stage-mixed');
    await page.reload();
    await expect(page.getByRole('button',{name:'Update payment details'})).toBeVisible();
    const larger = await json(await apply(page,coupon));
    expect(larger.rejection).toMatchObject({code:'DISCOUNT_MINIMUM',qualifyingSubtotalPiastres:350000});
    await expect(page.locator('.commerce-discount').getByRole('alert')).toContainText('EGP 3,500.00');
    expect((await owned(mixedKey)).payment.reference).toBe(mixed.payment.reference);

    await page.getByRole('button',{name:'Check order total'}).click();
    await expect(page.getByRole('button',{name:'Update payment details'})).toBeVisible();
    await page.getByRole('button',{name:'Update payment details'}).click();
    await page.getByRole('dialog').getByRole('button',{name:"No, I haven't transferred"}).click();
    await transfer(page,'EGP 4,500.00');
    await context.request.delete(api + '/commerce/cart', {headers:await headers(context)});
    await add('stage-eligible');
    await page.reload();
    await expect(page.getByRole('button',{name:'Update payment details'})).toBeVisible();
    await page.getByRole('button',{name:'Update payment details'}).click();
    await page.getByRole('dialog').getByRole('button',{name:"No, I haven't transferred"}).click();
    await transfer(page,'EGP 4,000.00');
    const undiscountedKey = key, undiscounted = await owned(key);

    const eligible = await json(await apply(page,'stage10'));
    expect(eligible).toMatchObject({code:coupon,totals:{subtotalPiastres:400000,discountPiastres:40000,totalPiastres:360000}});
    await expect(page.locator('.commerce-summary dl')).toContainText('EGP 400.00');
    await expect(page.getByRole('button',{name:'Update payment details'})).toBeVisible();
    await expect(page.getByRole('button',{name:'Copy transfer amount'})).toHaveCount(0);
    await expect(place(page)).toBeDisabled();
    await page.getByRole('button',{name:'Update payment details'}).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('button',{name:'Cancel',exact:true})).toBeFocused();
    await page.route('**/checkout/payments/*/cancel', async route => {
      expect((await route.fetch()).ok()).toBe(true);
      await route.abort('failed');
    }, {times:1});
    await dialog.getByRole('button',{name:"No, I haven't transferred"}).click();
    await transfer(page,'EGP 3,600.00');
    await amount(page,'EGP 3,600.00');
    expect(await owned(undiscountedKey)).toMatchObject({cancelledNoTransfer:true,payment:{reference:undiscounted.payment.reference}});
    expect(await owned(key)).toMatchObject({payment:{amountPiastres:360000},delivery:{method:'tomorrow',date:undiscounted.delivery.date}});
    await expect(page.getByLabel('Delivery option')).toHaveValue('tomorrow');
    expect(preparations.filter(value => value === key)).toHaveLength(1);
    await page.reload();
    await transfer(page,'EGP 3,600.00');
    await expect(page.getByLabel('Delivery option')).toHaveValue('tomorrow');

    expect((await json(await apply(page,'UNKNOWN'))).rejection).toMatchObject({code:'DISCOUNT_UNAVAILABLE',baseVerified:true});
    await amount(page,'EGP 3,600.00');
    await transfer(page,'EGP 3,600.00');
    await page.getByRole('button',{name:'Remove code'}).click();
    await expect(page.getByRole('button',{name:'Update payment details'})).toBeVisible();
    await expect(page.getByRole('button',{name:'Copy transfer amount'})).toHaveCount(0);
    await test.info().attach('discount-evidence', { contentType:'application/json', body:JSON.stringify({
      guest:guest.rejection, mixed:cod.rejection, largerMixed:larger.rejection,
      candidate:eligible.totals, oldAmount:undiscounted.payment.amountPiastres, replacementAmount:360000,
      originalRetained:true, replacementPreparations:1, rejectedReplacementPreserved:true, deliveryPreserved:'tomorrow',
      lostCancellationAcknowledgementRecovered:true,
    }, null, 2) });
  } finally {
    await admin.close();
  }
});

test('discount before first payment, late candidate, failed refresh and an existing proof retain the right obligation', async ({ browser, page, context }) => {
  test.setTimeout(120000);
  await useLegacyCheckout(page);
  const admin = await browser.newContext();
  try {
    await json(await post(admin, '/auth/login', {email:'admin@connected.example.test',password:'isolated-fixture-password'}));
    for (const code of ['RACEONE','RACETWO']) await json(await post(admin, '/admin/commerce/discounts', {
      code,name:'Disposable race discount',active:true,kind:'percentage',value:1000,
    }));
    const product = (await json(await context.request.get(api + '/public/products/restart-241000'))).product;
    await json(await post(context,'/commerce/cart/items',{productId:product._id,quantity:1}));
    const errors = [];
    page.on('pageerror',error => errors.push(error.message));
    let key;
    page.on('request', request => { if (request.url().endsWith('/checkout/quote')) key = request.postDataJSON().checkoutKey; });
    const owned = async () => json(await context.request.get(api + '/commerce/checkout/payments/' + key));
    await page.goto('/checkout');
    await page.getByLabel(/^Governorate/).selectOption('cairo');
    await amount(page,'EGP 2,410.00');
    expect((await json(await apply(page,'RACEONE'))).totals.totalPiastres).toBe(216900);
    await amount(page,'EGP 2,169.00');
    expect((await owned()).payment).toBeNull();
    let release;
    const held = new Promise(resolve => { release = resolve; });
    let received;
    const prepared = new Promise(resolve => { received = resolve; });
    await page.route('**/checkout/payments', async route => {
      if (route.request().method() !== 'POST') return route.continue();
      const response = await route.fetch();
      expect(response.status()).toBe(200);
      received();
      await held;
      await route.fulfill({ response }).catch(() => {});
    }, { times:1 });
    await page.getByRole('radio',{name:/InstaPay/}).check();
    await prepared;
    const original = await owned();
    expect(original.payment.amountPiastres).toBe(216900);

    let releaseCandidate;
    const candidateHeld = new Promise(resolve => { releaseCandidate = resolve; });
    let receiveCandidate;
    const candidateReceived = new Promise(resolve => { receiveCandidate = resolve; });
    await page.route('**/checkout/discount-candidate', async route => {
      if (route.request().postDataJSON().discountCode !== 'RACETWO') return route.continue();
      const response = await route.fetch();
      receiveCandidate();
      await candidateHeld;
      await route.fulfill({response}).catch(() => {});
    });
    const draft = page.getByRole('textbox',{name:'Discount code'});
    if (!await draft.isVisible()) await page.locator('.checkout-discount-editor > summary').click();
    await draft.fill('RACETWO');
    await page.getByRole('button',{name:'Apply code',exact:true}).click();
    await candidateReceived;
    await expect(page.getByRole('button',{name:'Copy transfer amount'})).toHaveCount(0);
    await amount(page,'EGP 2,169.00');
    expect((await json(await apply(page,'UNKNOWN'))).rejection.baseVerified).toBe(true);
    releaseCandidate();
    release();
    await transfer(page,'EGP 2,169.00');
    expect((await owned()).payment.reference).toBe(original.payment.reference);
    await page.unroute('**/checkout/discount-candidate');

    await page.route('**/checkout/discount-candidate', route => route.abort('failed'), {times:1});
    await draft.fill('UNKNOWN2');
    await page.getByRole('button',{name:'Apply code',exact:true}).click();
    await expect(page.getByRole('button',{name:'Check order total',exact:true})).toBeVisible();
    await page.route('**/checkout/quote', route => route.abort('failed'), {times:1});
    await page.getByRole('button',{name:'Check order total',exact:true}).click();
    await expect(page.getByRole('button',{name:'Retry payment details'})).toBeVisible();
    await expect(page.getByRole('button',{name:'Copy transfer amount'})).toHaveCount(0);
    await amount(page,'EGP 2,169.00');
    await page.getByRole('button',{name:'Retry payment details'}).click();
    await transfer(page,'EGP 2,169.00');

    const opaqueSession = await page.evaluate(() => Object.keys(sessionStorage).filter(name => name.startsWith('tw-checkout:') && !name.endsWith(':completed')).map(name => [name,sessionStorage.getItem(name)]));
    const secondTab = await context.newPage();
    await secondTab.addInitScript(entries => entries.forEach(([name,value]) => sessionStorage.setItem(name,value)),opaqueSession);
    await secondTab.goto('/checkout');
    await secondTab.getByLabel(/^Governorate/).selectOption('cairo');
    await transfer(secondTab,'EGP 2,169.00');
    await expect(page.getByText('A newer checkout choice is saved. Check the current total before continuing.')).toBeVisible();
    await expect(page.getByRole('button',{name:'Copy transfer amount'})).toHaveCount(0);
    await secondTab.close();
    await page.getByRole('button',{name:'Refresh order total'}).click();
    await transfer(page,'EGP 2,169.00');

    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADElEQVQImWO4NbsXAARVAgOYIL6CAAAAAElFTkSuQmCC','base64');
    const signed = await json(await post(context,'/commerce/uploads/sign',{purpose:'payment_proof',checkoutKey:key,mimeType:'image/png',sizeBytes:png.length}));
    const localUpload = new URL(signed.uploadUrl);
    expect(localUpload.hostname).toBe('127.0.0.1');
    expect((await context.request.put(localUpload.href,{headers:signed.headers,data:png})).ok()).toBe(true);
    await json(await post(context,`/commerce/uploads/${signed.upload.id}/complete`,{}));
    await json(await post(context,`/commerce/checkout/payments/${key}/proof`,{uploadId:signed.upload.id,senderName:'Disposable sender'}));
    const sameTotal = await json(await apply(page,'RACETWO'));
    expect(sameTotal.totals.totalPiastres).toBe(original.payment.amountPiastres);
    await expect(page.getByText(/Contact us to check the existing transfer/)).toBeVisible();
    await expect(page.getByRole('button',{name:'Update payment details'})).toHaveCount(0);
    await expect(page.getByRole('button',{name:'Copy transfer amount'})).toHaveCount(0);
    expect(await owned()).toMatchObject({canCancel:false,payment:{reference:original.payment.reference,proofReceived:true}});
    expect(errors).toEqual([]);
    await test.info().attach('race-evidence',{contentType:'application/json',body:JSON.stringify({
      firstPaymentPiastres:original.payment.amountPiastres, staleCandidateDiscarded:true, failedRefreshCopyDisabled:true, crossTabQuoteInvalidated:true, sameAmountChangedFingerprint:true, proofRetained:true,
    },null,2)});
  } finally { await admin.close(); }
});

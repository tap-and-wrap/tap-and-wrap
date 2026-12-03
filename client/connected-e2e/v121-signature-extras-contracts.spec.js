import { readFile } from 'node:fs/promises';
import { chooseImageFiles } from '../e2e/media-helpers.js';
import { test, expect, api, headers, post } from './visual-engraving-fixture.js';

async function data(response) {
  const payload = await response.json();
  expect(response.ok(), JSON.stringify(payload.error)).toBeTruthy();
  return payload.data;
}

test('expanded extras use real discovery, cart revisions, pending checkout and owner agreement', async ({ page, browser, context }, info) => {
  test.setTimeout(120000);
  const admin = await browser.newContext();
  const picture = await readFile(new URL('../public/media/tap-wrap-category-gifts-occasions.webp', import.meta.url));
  await context.route('https://catalog.connected.example.test/**', route => route.fulfill({ body: picture, contentType: 'image/webp' }));
  await admin.route('https://catalog.connected.example.test/**', route => route.fulfill({ body: picture, contentType: 'image/webp' }));
  const screenshot = async (tab, name, widths = [390, 1440], region = null) => {
    for (const width of widths) {
      await tab.setViewportSize({ width, height: 940 });
      await tab.evaluate(() => document.fonts.ready);
      expect(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      if (width === 390 || width === 1440) {
        await (region || tab).screenshot({ path: info.outputPath(name + '-' + width + '.png'), animations: 'disabled' });
      }
    }
  };
  try {
    await data(await post(admin, '/auth/login', { email: 'admin@connected.example.test', password: 'isolated-fixture-password' }));
    const category = (await data(await admin.request.get(api + '/public/products/restart-241000'))).product.category;
    const inventory = { mode: 'tracked', quantity: 10, approved: true, available: true };
    const common = { categoryId: category._id, visibility: 'public', status: 'ready', mainImageKey: 'fixtures/stage3.webp',
      galleryKeys: ['fixtures/stage3.webp'], inventory };
    const host = (await data(await post(admin, '/admin/products', { ...common, name: 'Rose Letter Gift Fixture',
      slug: 'rose-letter-gift-fixture', commercialCollection: 'signature', pricePiastres: 400000, priceApproved: true,
      contents: [{ label: 'Red roses', quantity: null }, { label: 'Personalized name', quantity: null }] }))).product;
    const pending = (await data(await post(admin, '/admin/products', { ...common, name: 'Fixture Watch',
      slug: 'fixture-price-confirmation-watch', commercialCollection: 'other', pricePiastres: null, priceApproved: false,
      variants: [{ key: 'warm-gold', attributes: [{ name: 'Finish', value: 'Warm gold' }], inventory },
        { key: 'silver', attributes: [{ name: 'Finish', value: 'Silver' }], inventory }] }))).product;
    const settingsUrl = api + '/admin/signature-add-ons';
    const settings = await data(await admin.request.get(settingsUrl));
    await data(await admin.request.patch(settingsUrl, { headers: await headers(admin), data: {
      expectedRevision: settings.revision, maxPerBox: settings.maxPerBox, items: settings.items,
      expanded: { scope: 'categories', categoryIds: [category._id], excludedCategoryIds: [], excludedProductIds: [], pendingPrice: true },
    } }));
    await page.goto('/products/' + host.slug);
    await page.getByText("What's inside", { exact: true }).click();
    await expect(page.getByText('Red roses', { exact: true })).toBeVisible();
    await screenshot(page, 'contents-accordion', [390, 1440], page.locator('details').filter({ has: page.getByText("What's inside", { exact: true }) }));
    const trigger = page.getByRole('button', { name: 'Choose your extras' });
    await trigger.scrollIntoViewIfNeeded();
    await screenshot(page, 'product-extras-trigger', [390, 1440], page.getByRole('region', { name: 'Gift extras' }));
    await trigger.click();
    const dialog = page.getByRole('dialog', { name: 'Choose your extras' });
    await dialog.getByRole('searchbox', { name: 'Search extras' }).fill('Fixture Watch');
    await dialog.getByRole('button', { name: 'Search', exact: true }).click();
    await expect(dialog.getByText('Fixture Watch · Warm gold', { exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: 'Add one Fixture Watch · Warm gold' }).click();
    await dialog.getByRole('button', { name: 'Add one Fixture Watch · Warm gold' }).click();
    await dialog.getByRole('button', { name: 'Add one Fixture Watch · Silver' }).click();
    await expect(dialog.getByLabel('Per box for Fixture Watch · Warm gold')).toHaveText('2');
    await dialog.getByRole('searchbox', { name: 'Search extras' }).fill('No matching extras fixture');
    await dialog.getByRole('button', { name: 'Search', exact: true }).click();
    await expect(dialog.getByText('No available choices on this page.')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Remove Fixture Watch Warm gold', exact: true })).toBeVisible();
    await dialog.getByRole('searchbox', { name: 'Search extras' }).fill('Fixture Watch');
    await dialog.getByRole('button', { name: 'Search', exact: true }).click();
    await expect(dialog.getByLabel('Per box for Fixture Watch · Warm gold')).toHaveText('2');
    await screenshot(page, 'selector-search-variants-quantities', [320, 390, 440, 768, 1024, 1440]);
    await page.setViewportSize({ width: 320, height: 700 });
    const removeSelected = dialog.getByRole('button', { name: 'Remove Fixture Watch Warm gold', exact: true });
    await removeSelected.focus();
    await expect(removeSelected).toBeFocused();
    await expect(removeSelected).toBeInViewport();
    const selectedBounds = await removeSelected.boundingBox();
    const footerBounds = await dialog.locator('.signature-extras-footer').boundingBox();
    expect(selectedBounds.y + selectedBounds.height).toBeLessThanOrEqual(footerBounds.y);
    await dialog.getByRole('button', { name: 'Save extras' }).click();
    await expect(dialog).toHaveCount(0);
    await page.getByRole('form', { name: 'Product options' }).getByRole('button', { name: 'Add to Cart', exact: true }).click();
    await expect.poll(async () => (await data(await context.request.get(api + '/commerce/cart'))).cart.items.length).toBe(1);
    await page.goto('/cart');
    await page.getByRole('button', { name: 'Edit extras' }).click();
    const edit = page.getByRole('dialog', { name: 'Edit gift extras' });
    await expect(edit.getByRole('button', { name: 'Remove Fixture Watch Silver', exact: true })).toBeVisible();
    await screenshot(page, 'cart-edit-extras');
    await edit.getByRole('button', { name: 'Remove Fixture Watch Silver', exact: true }).click();
    await edit.getByRole('button', { name: 'Save extras' }).click();
    await expect(edit).toHaveCount(0);
    const cart = (await data(await context.request.get(api + '/commerce/cart'))).cart;
    expect(cart.items[0].addOnItems).toEqual([expect.objectContaining({ id: pending._id, quantity: 2, priceState: 'pending', unitPricePiastres: null, variantKey: 'warm-gold' })]);
    const transfer = { checkoutKey: crypto.randomUUID(), paymentMethod: 'instapay', governorate: 'cairo' };
    const transferQuote = await data(await post(context, '/commerce/checkout/quote', transfer));
    expect(transferQuote.pendingExtrasVersion).toBe('pending-signature-extras-v1');
    const olderClient = await post(context, '/commerce/checkout/payments', { ...transfer, expectedFingerprint: transferQuote.fingerprint });
    expect(olderClient.status()).toBe(409);
    expect((await olderClient.json()).error.code).toBe('PENDING_EXTRA_ACKNOWLEDGEMENT_REQUIRED');
    await page.goto('/checkout');
    await page.getByLabel(/^Full name/).fill('Synthetic checkout name');
    await page.getByLabel(/^Phone number/).fill('01012345678');
    await page.getByLabel(/^Governorate/).selectOption('cairo');
    await page.getByLabel(/^City \/ Area/).fill('Synthetic city');
    await page.getByLabel(/^Street address/).fill('Synthetic checkout address');
    const acknowledge = page.getByRole('checkbox', { name: /I understand these additional prices/ });
    await expect(acknowledge).toBeEnabled();
    const submit = page.getByRole('button', { name: 'Place Order', exact: true });
    await expect(submit).toBeDisabled();
    await acknowledge.check();
    // Capture the summary and disclosure with form inputs redacted from evidence.
    await page.getByText('Price to be confirmed', { exact: true }).scrollIntoViewIfNeeded();
    await screenshot(page, 'pending-checkout-summary', [390, 1440], page.locator('.commerce-checkout-layout > .commerce-summary'));
    await screenshot(page, 'pending-checkout-consent', [390, 1440], page.locator('.commerce-payment'));
    const placed = page.waitForResponse(r => r.url().endsWith('/commerce/orders') && r.request().method() === 'POST');
    await submit.click();
    const order = (await data(await placed)).order;
    expect(order.totals.totalPiastres).toBe(400000);
    const operator = await admin.newPage();
    await operator.setViewportSize({ width: 390, height: 940 });
    await operator.goto('/admin/orders/' + order.id);
    const skip = operator.getByRole('link', { name: 'Skip to main content', exact: true });
    await expect.poll(() => skip.evaluate(node => node.getBoundingClientRect().bottom)).toBeLessThanOrEqual(0);
    await operator.keyboard.press('Tab');
    await expect(skip).toBeFocused();
    await expect.poll(() => skip.evaluate(node => node.getBoundingClientRect().top)).toBeGreaterThanOrEqual(0);
    await operator.keyboard.press('Enter');
    await expect(operator.locator('#main-content')).toBeFocused();
    await expect.poll(() => skip.evaluate(node => node.getBoundingClientRect().bottom)).toBeLessThanOrEqual(0);
    await operator.getByText('Payment verification and financial records', { exact: true }).click();
    const controls = operator.getByRole('region', { name: 'Pending item prices' });
    await expect(controls).toBeVisible();
    await controls.getByText(/Fixture Watch.*Warm gold/).click();
    await controls.getByLabel('Unit price (EGP)').fill('125.00');
    await controls.getByLabel('Private reason or agreement evidence').fill('Synthetic offer evidence.');
    await expect(controls.getByText(/EGP\s+250\.00/)).toBeVisible();
    for (const width of [390, 1440]) {
      await operator.setViewportSize({ width, height: 940 });
      await controls.evaluate(async panel => {
        await document.fonts.ready;
        document.activeElement?.blur();
        const headerBottom = document.querySelector('header')?.getBoundingClientRect().bottom ?? 0;
        window.scrollBy({ top: panel.getBoundingClientRect().top - headerBottom - 12, behavior: 'instant' });
      });
      await expect.poll(() => skip.evaluate(node => node.getBoundingClientRect().bottom)).toBeLessThanOrEqual(0);
      await operator.screenshot({ path: info.outputPath(`pending-owner-quote-${width}.png`), animations: 'disabled' });
    }
    await controls.getByRole('button', { name: 'Save offered price' }).click();
    await operator.getByRole('button', { name: 'Confirm item change' }).click();
    await expect(controls.getByText(/Fixture Watch.*offered/)).toBeVisible();
    await controls.getByLabel('Private reason or agreement evidence').fill('Synthetic customer WhatsApp acceptance.');
    await controls.getByLabel(/Customer agreed/).check();
    await controls.getByRole('button', { name: 'Record WhatsApp agreement' }).click();
    await operator.getByRole('button', { name: 'Confirm item change' }).click();
    await expect(controls.getByText(/Fixture Watch.*accepted/)).toBeVisible();
  } finally { await admin.close(); }
});

test('pending InstaPay keeps an immutable initial transfer through agreement and final cash collection', async ({ page, browser, context }, info) => {
  test.setTimeout(120000);
  const admin = await browser.newContext();
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADElEQVQImWO4NbsXAARVAgOYIL6CAAAAAElFTkSuQmCC', 'base64');
  try {
    await data(await post(admin, '/auth/login', { email: 'admin@connected.example.test', password: 'isolated-fixture-password' }));
    const category = (await data(await admin.request.get(api + '/public/products/restart-241000'))).product.category;
    const inventory = { mode: 'tracked', quantity: 10, approved: true, available: true };
    const common = { categoryId: category._id, visibility: 'public', status: 'ready', mainImageKey: 'fixtures/payment.webp',
      galleryKeys: ['fixtures/payment.webp'], inventory };
    async function product(slug, pricePiastres, additional = {}) {
      return (await data(await post(admin, '/admin/products', { ...common, name: slug, slug, pricePiastres, priceApproved: pricePiastres !== null, ...additional }))).product;
    }
    const host = await product('instapay-signature-fixture', 150000, { commercialCollection: 'signature' });
    const known = await product('instapay-priced-extra-fixture', 2500);
    const pending = await product('instapay-pending-extra-fixture', null);
    const settingsUrl = api + '/admin/signature-add-ons';
    const settings = await data(await admin.request.get(settingsUrl));
    await data(await admin.request.patch(settingsUrl, { headers: await headers(admin), data: {
      expectedRevision: settings.revision, maxPerBox: settings.maxPerBox, items: settings.items,
      expanded: { scope: 'categories', categoryIds: [category._id], excludedCategoryIds: [], excludedProductIds: [], pendingPrice: true },
    } }));
    const addOns = [{ kind: 'product', id: known._id, quantity: 2 }, { kind: 'product', id: pending._id, quantity: 1, priceState: 'pending' }];
    const cart = await data(await post(context, '/commerce/cart/items', { productId: host._id, quantity: 2, addOns }));
    expect(cart.cart.items[0].addOnItems).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: known._id, quantity: 4, quantityPerBox: 2 }),
      expect.objectContaining({ id: pending._id, quantity: 2, quantityPerBox: 1, unitPricePiastres: null }),
    ]));
    const consentCheckout = { checkoutKey: crypto.randomUUID(), paymentMethod: 'instapay', governorate: 'cairo' };
    const oldConsent = (await data(await post(context, '/commerce/checkout/quote', consentCheckout))).fingerprint;
    const cartLine = cart.cart.items[0];
    const editExtras = async (selection, expectedToken) => data(await context.request.patch(api + '/commerce/cart/items/' + cartLine.id + '/add-ons', {
      headers: await headers(context), data: { addOns: selection, expectedToken },
    }));
    const updatedCart = await editExtras([addOns[0], { ...addOns[1], quantity: 2 }], cartLine.addOnEditToken);
    const changedQuote = await data(await post(context, '/commerce/checkout/quote', consentCheckout));
    expect(changedQuote.fingerprint).not.toBe(oldConsent);
    const staleConsent = await post(context, '/commerce/checkout/payments', {
      ...consentCheckout, expectedFingerprint: changedQuote.fingerprint, pendingExtrasAcknowledgedFingerprint: oldConsent,
    });
    expect(staleConsent.status()).toBe(409);
    expect((await staleConsent.json()).error.code).toBe('PENDING_EXTRA_ACKNOWLEDGEMENT_REQUIRED');
    await editExtras(addOns, updatedCart.cart.items[0].addOnEditToken);
    const merchantPrice = async (revision, pricePiastres) => (await data(await admin.request.patch(api + '/admin/products/' + pending._id, {
      headers: await headers(admin), data: { expectedRevision: revision, pricePiastres, priceApproved: pricePiastres !== null },
    }))).product;
    const priced = await merchantPrice(pending.revision, 11000);
    const drift = await post(context, '/commerce/checkout/quote', consentCheckout);
    expect(drift.status()).toBe(409);
    expect((await drift.json()).error.code).toBe('ADD_ON_PRICE_CHANGED');
    await merchantPrice(priced.revision, null);
    const payments = [];
    page.on('request', request => {
      if (request.method() === 'POST' && request.url().endsWith('/checkout/payments')) payments.push(request.postDataJSON());
    });
    await page.goto('/checkout');
    await page.getByLabel(/^Full name/).fill('Synthetic payer');
    await page.getByLabel('Phone number').fill('01012345678');
    await page.getByLabel(/^Governorate/).selectOption('cairo');
    await page.getByLabel(/^City \/ Area/).fill('Synthetic city');
    await page.getByLabel(/^Street address/).fill('Synthetic address');
    await page.getByRole('radio', { name: /InstaPay/ }).check();
    const acknowledgement = page.getByRole('checkbox', { name: /I understand these additional prices/ });
    await expect(acknowledgement).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Copy transfer amount' })).toHaveCount(0);
    expect(payments).toHaveLength(0);
    const prepared = page.waitForResponse(r => r.url().endsWith('/checkout/payments') && r.request().method() === 'POST');
    await acknowledgement.check();
    const reference = (await data(await prepared)).payment;
    expect(reference.amountPiastres).toBe(310000);
    const amount = page.locator('.checkout-transfer-amount');
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 940 });
      await expect(amount.getByRole('button', { name: 'Copy transfer amount' })).toHaveText('EGP 3,100.00');
      await amount.screenshot({ path: info.outputPath(`pending-instapay-confirmed-amount-${width}.png`), animations: 'disabled' });
    }
    expect(payments[0].pendingExtrasAcknowledgedFingerprint).toBe(payments[0].expectedFingerprint);
    const replay = (await data(await post(context, '/commerce/checkout/payments', payments[0]))).payment;
    expect(replay.reference).toBe(reference.reference);
    const abandoned = { checkoutKey: crypto.randomUUID(), paymentMethod: 'instapay', governorate: 'cairo' };
    const abandonedQuote = await data(await post(context, '/commerce/checkout/quote', abandoned));
    const old = (await data(await post(context, '/commerce/checkout/payments', {
      ...abandoned, expectedFingerprint: abandonedQuote.fingerprint, pendingExtrasAcknowledgedFingerprint: abandonedQuote.fingerprint,
    }))).payment;
    await data(await post(context, '/commerce/checkout/payments/' + abandoned.checkoutKey + '/cancel', { noTransferConfirmed: true }));
    const late = (await data(await admin.request.get(api + '/admin/commerce/checkout-payments?reference=' + old.reference))).payments;
    expect(late).toEqual([expect.objectContaining({ reference: old.reference, cancelledNoTransfer: true, proofReceived: false, state: 'reconciliation' })]);
    const stranger = await browser.newContext();
    try {
      const other = await data(await stranger.request.get(api + '/commerce/checkout/payments/' + payments[0].checkoutKey));
      expect(other.payment).toBeNull();
    } finally { await stranger.close(); }
    await page.getByLabel('Transfer sender name').fill('Synthetic sender');
    await chooseImageFiles(page, page, /^InstaPay: Choose screenshot/i, { name: 'synthetic-proof.png', mimeType: 'image/png', buffer: png });
    const placed = page.waitForResponse(r => r.url().endsWith('/commerce/orders') && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Place Order', exact: true }).click();
    const order = (await data(await placed)).order;
    expect(order.paymentState).toBe('awaiting_verification');
    expect(order.checkoutPayment).toMatchObject({ amountPiastres: 310000, reference: reference.reference });
    const orderPath = '/admin/commerce/orders/' + order.id;
    let current = (await data(await admin.request.get(api + orderPath))).order;
    const proof = current.proofs[0];
    expect(proof.scope).toBe('checkout');
    const command = async input => {
      current = (await data(await post(admin, orderPath + '/accounting', {
        revision: current.revision, operationKey: crypto.randomUUID(), reason: 'Synthetic recorded evidence', ...input,
      }))).order;
    };
    await command({ action: 'collection', scope: 'checkout', amountPiastres: 310000, method: 'instapay', reference: 'FIXTURE_INITIAL', reconciled: true });
    expect(current.paymentState).toBe('partially_paid');
    expect(current.accounting.unresolvedCharges).toBe(2);
    const transition = async fulfillmentState => admin.request.patch(api + orderPath + '/state', {
      headers: await headers(admin), data: { revision: current.revision, fulfillmentState },
    });
    for (const state of ['confirmed', 'preparing']) current = (await data(await transition(state))).order;
    const blocked = await transition('out_for_delivery');
    expect(blocked.status()).toBe(409);
    expect((await blocked.json()).error.code).toBe('CHARGE_ACCEPTANCE_REQUIRED');
    current = (await data(await admin.request.get(api + orderPath))).order;
    const pendingCharge = current.accounting.charges.find(charge => charge.kind === 'pending_merchandise').id;
    await command({ action: 'pending_offer', chargeId: pendingCharge, unitPricePiastres: 10000, collectionMethod: 'cod' });
    await command({ action: 'pending_accept', chargeId: pendingCharge, quotationVersion: 1, customerConfirmed: true });
    await command({ action: 'quote_charge', chargeId: 'shipping', pricing: 'quoted', amountPiastres: 5000, collectionMethod: 'cod' });
    await command({ action: 'accept_charge', chargeId: 'shipping', accepted: true, customerConfirmed: true, method: 'cod' });
    expect(current.accounting.outstandingPiastres).toBe(25000);
    current = (await data(await transition('out_for_delivery'))).order;
    await command({ action: 'collection', scope: 'all_agreed', amountPiastres: 25000, method: 'cod', reference: 'FIXTURE_FINAL_CASH', reconciled: true });
    expect(current.paymentState).toBe('paid');
    expect(current.accounting.outstandingPiastres).toBe(0);
    expect(current.accounting.netReceivedPiastres).toBe(335000);
    expect(current.checkoutPayment).toMatchObject(order.checkoutPayment);
    expect(current.proofs[0]).toMatchObject({ id: proof.id, scope: 'checkout', state: 'verified' });
    expect(current.accounting.settlements[0].allocations).toEqual([{ scope: 'merchandise', amountPiastres: 310000 }]);
  } finally { await admin.close(); }
});

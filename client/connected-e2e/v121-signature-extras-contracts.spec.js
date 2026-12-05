import { readFile } from 'node:fs/promises';
import { chooseImageFiles } from '../e2e/media-helpers.js';
import { test, expect, api, headers, post } from './visual-engraving-fixture.js';

async function data(response) {
  const payload = await response.json();
  expect(response.ok(), JSON.stringify(payload.error)).toBeTruthy();
  return payload.data;
}

test('Admin saves untouched extras lists, retains exclusions, and reloads a conflicting revision', async ({ page, context }) => {
  await data(await post(context, '/auth/login', { email: 'admin@connected.example.test', password: 'isolated-fixture-password' }));
  const product = (await data(await context.request.get(api + '/public/products/restart-241000'))).product;
  const url = api + '/admin/signature-add-ons';
  const load = async () => data(await context.request.get(url));
  const initial = await load();
  const patch = async payload => context.request.patch(url, { headers: await headers(context), data: payload });
  const legacy = await data(await patch({ expectedRevision: initial.revision, items: initial.items, maxPerBox: initial.maxPerBox, expanded: null }));
  await page.goto('/admin/storefront');
  await page.getByText('Expanded catalogue policy', { exact: true }).click();
  const scope = page.getByLabel('Catalogue scope');
  const save = async () => {
    const response = page.waitForResponse(r => r.url() === url && r.request().method() === 'PATCH');
    await page.getByRole('button', { name: 'Save signature extras' }).click();
    return response;
  };
  await scope.selectOption('all_other');
  const first = await data(await save());
  expect(first.revision).toBe(legacy.revision + 1);
  expect(first.expanded).toEqual({ scope: 'all_other', categoryIds: [], excludedCategoryIds: [], excludedProductIds: [], pendingPrice: false });
  await page.getByLabel('Excluded category IDs').fill(product.category._id);
  await page.getByLabel('Excluded product IDs').fill(' ' + product._id + ', ' + product._id + ' ');
  const pending = page.getByRole('checkbox', { name: /Allow eligible items/ });
  await pending.check();
  const retained = await data(await save());
  expect(retained.expanded).toMatchObject({ excludedCategoryIds: [product.category._id], excludedProductIds: [product._id], pendingPrice: true });
  await scope.selectOption('');
  await scope.selectOption('all_other');
  await expect(pending).toBeChecked();
  await expect(page.getByLabel('Excluded product IDs')).toHaveValue(product._id);
  await data(await patch({ expectedRevision: retained.revision, items: retained.items, maxPerBox: 4, expanded: retained.expanded }));
  expect((await save()).status()).toBe(409);
  await expect(page.getByLabel('Excluded product IDs')).toHaveValue(product._id);
  await page.getByRole('button', { name: 'Reload saved extras' }).click();
  await expect(page.getByRole('spinbutton', { name: 'Maximum extras per box', exact: true })).toHaveValue('4');
  expect((await data(await save())).expanded).toEqual(retained.expanded);
});

test('Made by Request discovery and shared extra rows retain selection, limits and artwork', async ({ page, browser, context }, info) => {
  test.setTimeout(120000);
  const admin = await browser.newContext();
  try {
    await data(await post(admin, '/auth/login', { email: 'admin@connected.example.test', password: 'isolated-fixture-password' }));
    await context.route('https://catalog.connected.example.test/**', route => route.fulfill({ status: 404 }));
    const category = (await data(await admin.request.get(api + '/public/products/restart-241000'))).product.category;
    const common = { categoryId: category._id, visibility: 'public', status: 'ready', mainImageKey: 'fixtures/refinements.webp',
      galleryKeys: ['fixtures/refinements.webp'], inventory: { mode: 'tracked', quantity: 5, approved: false, available: true } };
    const create = async (name, slug, additional) => (await data(await post(admin, '/admin/products', { ...common, name, slug, ...additional }))).product;
    const host = await create('Extras Handover Fixture', 'extras-handover-fixture', { commercialCollection: 'signature', pricePiastres: 250000,
      priceApproved: true, inventory: { mode: 'made_to_order', approved: true, available: true } });
    const pending = await create('Availability Review Watch', 'availability-review-watch', { commercialCollection: 'other',
      description: 'Fixture description to preserve', contents: [{ label: 'Fixture contents', quantity: null }] });
    const settingsUrl = api + '/admin/signature-add-ons';
    const settings = await data(await admin.request.get(settingsUrl));
    await data(await admin.request.patch(settingsUrl, { headers: await headers(admin), data: {
      expectedRevision: settings.revision, maxPerBox: 20, items: [{ kind: 'component', id: 'chocolate-1', enabled: true, maxQuantity: 2 }],
      expanded: { scope: 'categories', categoryIds: [category._id], excludedCategoryIds: [], excludedProductIds: [], pendingPrice: true },
    } }));
    const discovery = async () => (await data(await context.request.get(api + '/commerce/signature-extras/' + host._id + '?section=shop&q=Availability+Review+Watch'))).items;
    expect(await discovery()).toEqual([]);
    const patch = async expectedRevision => admin.request.patch(api + '/admin/products/' + pending._id + '/inventory', {
      headers: await headers(admin), data: { expectedRevision, mode: 'made_to_order', quantity: null, approved: true, available: true },
    });
    const updated = (await data(await patch(pending.revision))).product;
    expect(updated).toMatchObject({ _id: pending._id, slug: pending.slug, description: pending.description,
      contents: pending.contents, pricePiastres: null, galleryKeys: pending.galleryKeys, variants: pending.variants });
    expect((await patch(pending.revision)).status()).toBe(409);
    expect(await discovery()).toEqual([expect.objectContaining({ id: pending._id, priceState: 'pending', pricePiastres: null, available: true })]);

    for (let i = 0; i < 13; i++) {
      await create('Page choice ' + i, 'handover-page-choice-' + i, { commercialCollection: 'other', pricePiastres: 1000,
        priceApproved: true, inventory: { mode: 'tracked', quantity: 3, approved: true, available: true } });
    }
    await page.goto('/products/' + host.slug);
    const trigger = page.getByRole('button', { name: 'Choose your extras' });
    await trigger.click();
    const dialog = page.getByRole('dialog', { name: 'Choose your extras' });
    await expect(dialog.getByRole('heading', { name: 'Selected extras' })).toHaveCount(0);
    const searchFor = async text => {
      await dialog.getByRole('searchbox', { name: 'Search extras' }).fill(text);
      await dialog.getByRole('button', { name: 'Search', exact: true }).click();
    };
    await searchFor('Availability Review Watch');
    await dialog.getByRole('button', { name: 'Add one Availability Review Watch' }).click();
    await searchFor('Page choice');
    const more = dialog.getByRole('button', { name: 'More choices' });
    await more.click();
    const paged = dialog.getByRole('button', { name: /^Add one Page choice 12$/ });
    await paged.click();
    await paged.click();
    await paged.click();
    await paged.click();
    await expect(dialog.getByText('Only 3 of this item are currently available.')).toBeVisible();
    await expect(dialog.getByLabel('Per box for Page choice 12')).toHaveText('3');
    await dialog.getByRole('searchbox', { name: 'Search extras' }).clear();
    await dialog.getByRole('button', { name: 'Chocolates', exact: true }).click();
    const addChocolate = dialog.getByRole('button', { name: 'Add one Synthetic chocolate-1' });
    const art = dialog.locator('img.signature-extras-cutout');
    await expect(art).toHaveAttribute('src', /\/1200\/chocolate\/chocolate-1-builder\.webp$/);
    await expect.poll(() => art.evaluate(el => el.complete && el.naturalWidth > 0)).toBe(true);
    await addChocolate.click();
    await addChocolate.click();
    await addChocolate.press('Enter');
    await addChocolate.press('Enter');
    await expect(dialog.getByText('You can add up to 2 units of this extra per box.')).toHaveCount(1);
    const notice = dialog.locator('[data-sonner-toast]');
    await expect(notice).toBeInViewport();
    const toastBounds = await notice.boundingBox();
    expect(toastBounds.y).toBeGreaterThanOrEqual((await dialog.boundingBox()).y);
    await expect(dialog.getByLabel('Per box for Synthetic chocolate-1')).toHaveText('2');
    // Leave the limit feedback out of the clean layout screenshots.
    await dialog.getByRole('button', { name: 'Chocolates', exact: true }).hover();
    await expect(notice).toHaveCount(0);
    const capture = async (name, width) => {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => document.fonts.ready);
      const layout = await dialog.evaluate(root => {
        const body = root.querySelector('.signature-extras-body'), footer = root.querySelector('.signature-extras-footer');
        return { horizontallyFits: root.scrollWidth <= root.clientWidth && body.scrollWidth <= body.clientWidth,
          footerClear: body.getBoundingClientRect().bottom <= footer.getBoundingClientRect().top + 1 };
      });
      expect(layout).toEqual({ horizontallyFits: true, footerClear: true });
      if (name === 'chocolates' && width === 1440) expect((await dialog.boundingBox()).height).toBeLessThan(520);
      if ([390,1440].includes(width)) await dialog.screenshot({ path: info.outputPath(name + '-' + width + '.png'), animations: 'disabled' });
    };
    for (const width of [320,390,440,768,1024,1440]) await capture('chocolates', width);
    await dialog.getByRole('button', { name: 'Selected (3)' }).click();
    await expect(dialog.getByText('Price to be confirmed', { exact: true })).toBeVisible();
    await expect(dialog.getByText(/We confirm extra prices on WhatsApp/)).toBeVisible();
    const missing = dialog.getByRole('listitem').filter({ hasText: 'Availability Review Watch' }).locator('.signature-extras-thumbnail svg');
    await expect(missing).toBeVisible();
    await expect(dialog.getByText('Artwork unavailable')).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Remove one Synthetic chocolate-1' }).click();
    for (const width of [320,390,440,768,1024,1440]) await capture('selected-and-pending', width);
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(trigger).toBeFocused();
    await trigger.click();
    await expect(dialog.getByRole('button', { name: 'Selected (0)' })).toBeVisible();
  } finally { await admin.close(); }
});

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
    await dialog.getByRole('button', { name: 'Selected (2)', exact: true }).click();
    await expect(dialog.getByRole('button', { name: 'Remove one Fixture Watch · Warm gold', exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: 'Shop Gifts', exact: true }).click();
    await dialog.getByRole('searchbox', { name: 'Search extras' }).fill('Fixture Watch');
    await dialog.getByRole('button', { name: 'Search', exact: true }).click();
    await expect(dialog.getByLabel('Per box for Fixture Watch · Warm gold')).toHaveText('2');
    await screenshot(page, 'selector-search-variants-quantities', [320, 390, 440, 768, 1024, 1440]);
    await page.setViewportSize({ width: 320, height: 700 });
    await dialog.getByRole('button', { name: 'Selected (2)', exact: true }).click();
    const removeSelected = dialog.getByRole('button', { name: 'Remove one Fixture Watch · Warm gold', exact: true });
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
    await edit.getByRole('button', { name: 'Selected (2)', exact: true }).click();
    await expect(edit.getByRole('button', { name: 'Remove one Fixture Watch · Silver', exact: true })).toBeVisible();
    await screenshot(page, 'cart-edit-extras');
    await edit.getByRole('button', { name: 'Remove one Fixture Watch · Silver', exact: true }).click();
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
    const payments = [];
    page.on('request', request => {
      if (request.method() === 'POST' && request.url().endsWith('/checkout/payments')) payments.push(request.url());
    });
    await page.goto('/checkout');
    await page.getByLabel(/^Full name/).fill('Synthetic checkout name');
    await page.getByLabel(/^Phone number/).fill('01012345678');
    await page.getByLabel(/^Governorate/).selectOption('cairo');
    await page.getByLabel(/^City \/ Area/).fill('Synthetic city');
    await page.getByLabel(/^Street address/).fill('Synthetic checkout address');
    const submit = page.getByRole('button', { name: 'Place Order', exact: true });
    await expect(page.getByText(/By placing your order, you acknowledge these charges are pending/i)).toBeVisible();
    await expect(submit).toBeEnabled();
    // Capture the summary and disclosure with form inputs redacted from evidence.
    await page.getByText('Extras awaiting price confirmation', { exact: true }).click();
    await screenshot(page, 'pending-checkout-summary', [390, 1440], page.locator('.commerce-checkout-layout > .commerce-summary'));
    await screenshot(page, 'pending-checkout-consent', [390, 1440], page.locator('.commerce-payment'));
    expect(payments).toHaveLength(0);
    const placed = page.waitForResponse(r => r.url().endsWith('/commerce/orders') && r.request().method() === 'POST');
    await submit.click();
    const placedResponse = await placed;
    const body = placedResponse.request().postDataJSON();
    expect(body.manualCheckout.version).toBe(2);
    expect(body.pendingExtrasAcknowledgedFingerprint).toBe(body.manualCheckout.fingerprint);
    const order = (await data(placedResponse)).order;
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

test('manual InstaPay reprices boxes and discounts without issuing references', async ({ page, browser, context }, info) => {
  test.setTimeout(90000);
  const admin = await browser.newContext();
  try {
    await data(await post(admin, '/auth/login', { email: 'admin@connected.example.test', password: 'isolated-fixture-password' }));
    const category = (await data(await admin.request.get(api + '/public/products/restart-241000'))).product.category;
    const product = async (name, pricePiastres, commercialCollection = 'other') => (await data(await post(admin, '/admin/products', {
      name, slug: name, pricePiastres, commercialCollection, priceApproved: pricePiastres !== null,
      categoryId: category._id, visibility: 'public', status: 'ready', mainImageKey: 'fixtures/payment.webp',
      galleryKeys: ['fixtures/payment.webp'], inventory: { mode: 'tracked', quantity: 20, approved: true, available: true },
    }))).product;
    const host = await product('discount-recovery-signature', 200000, 'signature');
    const known = await product('discount-recovery-priced', 66000);
    const pendingA = await product('discount-recovery-pending-a', null);
    const pendingB = await product('discount-recovery-pending-b', null);
    const settingsUrl = api + '/admin/signature-add-ons';
    const settings = await data(await admin.request.get(settingsUrl));
    await data(await admin.request.patch(settingsUrl, { headers: await headers(admin), data: {
      expectedRevision: settings.revision, maxPerBox: settings.maxPerBox, items: settings.items,
      expanded: { scope: 'categories', categoryIds: [category._id], excludedCategoryIds: [], excludedProductIds: [], pendingPrice: true },
    } }));
    await data(await post(admin, '/admin/commerce/discounts', { code: 'PENDINGTEN', name: 'Fixture promotion',
      active: true, kind: 'percentage', value: 1000, minimumSubtotalPiastres: 400000, authenticatedOnly: true }));
    await data(await post(context, '/auth/login', { email: 'bob@connected.example.test', password: 'isolated-fixture-password' }));
    const addOns = [{ kind: 'product', id: known._id, quantity: 1 }, ...[pendingA, pendingB].map(item => ({ kind: 'product', id: item._id, quantity: 1, priceState: 'pending' }))];
    await data(await post(context, '/commerce/cart/items', { productId: host._id, quantity: 1, addOns }));
    const paymentRequests = [];
    page.on('request', request => {
      if (request.method() === 'POST' && request.url().endsWith('/checkout/payments')) paymentRequests.push(request.postDataJSON());
    });
    async function capture(selector, name) {
      for (const width of [390, 1440]) {
        await page.setViewportSize({ width, height: 940 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await page.locator(selector).screenshot({ path: info.outputPath(`${name}-${width}.png`), animations: 'disabled',
          style: '.site-header, .announcement, .skip-navigation, [data-sonner-toaster], .checkout-transfer-card bdi { visibility: hidden !important; }' });
      }
    }
    await page.goto('/checkout');
    await page.getByRole('radio', { name: /InstaPay/ }).check();
    await expect(page.getByLabel(/^Governorate/)).toHaveValue('');
    await expect(page.getByRole('radio', { name: 'Cash on Delivery' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copy transfer amount' })).toHaveText('EGP 2,660.00');
    await expect(page.getByRole('button', { name: 'Copy transfer destination' })).toBeVisible();
    const sender = page.getByLabel('Transfer sender name');
    await expect(sender).toHaveJSProperty('required', true);
    await expect(page.getByRole('button', { name: /^InstaPay: Choose screenshot/i })).toHaveAccessibleDescription(/Transaction screenshot.*required/i);
    await sender.fill('Fixture guest sender');
    await chooseImageFiles(page, page, /^InstaPay: Choose screenshot/i, {
      name: 'guest-proof-before-address.png', mimeType: 'image/png',
      buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADElEQVQImWO4NbsXAARVAgOYIL6CAAAAAElFTkSuQmCC', 'base64'),
    });
    await expect(page.getByText('guest-proof-before-address.png')).toBeVisible();
    await expect(page.locator('.commerce-summary')).toContainText('Confirmed later');
    await capture('.commerce-payment', 'instapay-before-governorate');
    await page.getByLabel(/^Governorate/).selectOption('cairo');
    await page.getByRole('radio', { name: /InstaPay/ }).check();
    const amount = page.getByRole('button', { name: 'Copy transfer amount' });
    await expect(amount).toHaveText('EGP 2,660.00');
    await expect(sender).toHaveValue('Fixture guest sender');
    await expect(page.getByText('guest-proof-before-address.png')).toBeVisible();
    await page.getByRole('button', { name: 'Remove screenshot' }).click();
    const spacing = [];
    for (const width of [320, 390, 440, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 940 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const inputBounds = await sender.boundingBox();
      const proofLabel = await page.locator('.checkout-manual-proof .checkout-proof-label').boundingBox();
      const gap = proofLabel.y - inputBounds.y - inputBounds.height;
      expect(gap).toBeGreaterThanOrEqual(20);
      expect(gap).toBeLessThanOrEqual(24);
      spacing.push({ width, gap });
    }
    await info.attach('instapay-required-field-spacing', { body: JSON.stringify(spacing), contentType: 'application/json' });
    await capture('.checkout-pending-charges', 'pending-charge-disclosure');
    async function applyCode() {
      const input = page.getByRole('textbox', { name: 'Discount code', exact: true });
      if (!await input.isVisible()) await page.locator('.checkout-discount-editor > summary').click();
      await input.fill('PENDINGTEN');
      const response = page.waitForResponse(result => result.url().endsWith('/checkout/discount-candidate'));
      await page.getByRole('button', { name: 'Apply code', exact: true }).click();
      return data(await response);
    }
    const rejected = await applyCode();
    expect(rejected.rejection).toMatchObject({ code: 'DISCOUNT_MINIMUM', qualifyingSubtotalPiastres: 266000, baseVerified: true });
    await expect(amount).toHaveText('EGP 2,660.00');
    await capture('.commerce-summary', 'checkout-rejected-discount');
    async function increase(total) {
      await page.goto('/cart');
      await expect(page.getByText('Some extras are awaiting price confirmation.')).toBeVisible();
      await expect(page.locator('.cart-extras li').first()).toBeHidden();
      await capture('.cart-v2-line', 'cart-extras-collapsed-' + total);
      const disclosure = page.locator('.cart-extras summary');
      await expect(disclosure).toHaveCSS('display', 'flex');
      await expect(disclosure).toHaveCSS('list-style-type', 'none');
      await expect(disclosure).toHaveCSS('text-decoration-line', 'none');
      await disclosure.press('Enter');
      await expect(page.locator('.cart-extras li').first()).toBeVisible();
      await expect(page.locator('.cart-extra-price').filter({ hasText: 'Price later' })).toHaveCount(2);
      await expect(page.locator('.cart-extras li').first()).not.toContainText('per box');
      await page.getByRole('button', { name: /^Increase quantity for/ }).click();
      await expect(page.locator('.cart-v2-total')).toContainText(total);
      await capture('.cart-v2-line', 'cart-extras-expanded-' + total);
      await page.getByRole('link', { name: 'Proceed to Checkout' }).click();
      await page.getByLabel(/^Governorate/).selectOption('cairo');
      await page.getByRole('radio', { name: /InstaPay/ }).check();
      await expect(amount).toHaveText(total);
    }
    await increase('EGP 5,320.00');
    expect((await applyCode()).totals).toMatchObject({ totalPiastres: 478800, discountPiastres: 53200 });
    await expect(amount).toHaveText('EGP 4,788.00');
    const savings = page.locator('.checkout-discount-chip .checkout-discount-savings');
    const discountLine = page.locator('dl .checkout-discount-savings');
    await expect(savings).toHaveText(/EGP\s+532\.00 saved/);
    await expect(savings).toHaveCSS('color', 'rgb(47, 107, 74)');
    await expect(discountLine).toHaveCSS('color', 'rgb(47, 107, 74)');
    await page.locator('.checkout-pending-items summary').click();
    await expect(page.locator('.checkout-pending-items dl')).toBeVisible();
    await capture('.checkout-instapay', 'manual-instapay-two-boxes');
    await capture('.commerce-summary', 'checkout-verified-discount');
    const staleProof = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADElEQVQImWO4NbsXAARVAgOYIL6CAAAAAElFTkSuQmCC', 'base64');
    await chooseImageFiles(page, page, /^InstaPay: Choose screenshot/i, { name: 'stale-fixture.png', mimeType: 'image/png', buffer: staleProof });
    await expect(page.getByAltText('Selected transaction screenshot')).toBeVisible();
    await page.getByRole('button', { name: 'Remove code' }).click();
    await expect(page.locator('.checkout-instapay [role=alert]').filter({ hasText: 'Your screenshot is still available here' })).toBeVisible();
    await expect(page.getByAltText('Selected transaction screenshot')).toBeVisible();
    await expect(amount).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Place Order', exact: true })).toBeDisabled();
    await applyCode();
    await expect(amount).toHaveText('EGP 4,788.00');
    await page.getByRole('button', { name: 'Remove screenshot' }).click();
    await page.getByRole('button', { name: 'Remove code' }).click();
    await expect(amount).toHaveText('EGP 5,320.00');
    await increase('EGP 7,980.00');
    expect((await applyCode()).totals).toMatchObject({ totalPiastres: 718200, discountPiastres: 79800 });
    await expect(amount).toHaveText('EGP 7,182.00');
    await page.getByRole('radio', { name: 'Cash on Delivery' }).check();
    await expect(amount).toHaveCount(0);
    await capture('.commerce-summary', 'checkout-cod');
    expect(paymentRequests).toHaveLength(0);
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
    await data(await post(context, '/auth/login', { email: 'alice@connected.example.test', password: 'isolated-fixture-password' }));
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
    await page.getByRole('radio', { name: /InstaPay/ }).check();
    const amount = page.locator('.checkout-transfer-amount');
    await expect(amount.getByRole('button', { name: 'Copy transfer amount' })).toHaveText('EGP 3,100.00');
    await expect(page.getByRole('button', { name: 'Place Order', exact: true })).toBeDisabled();
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 940 });
      await amount.screenshot({ path: info.outputPath(`pending-instapay-confirmed-amount-${width}.png`), animations: 'disabled' });
    }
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
      const other = await data(await stranger.request.get(api + '/commerce/checkout/payments/' + abandoned.checkoutKey));
      expect(other.payment).toBeNull();
    } finally { await stranger.close(); }
    await page.getByLabel('Transfer sender name').fill('Synthetic sender');
    await chooseImageFiles(page, page, /^InstaPay: Choose screenshot/i, { name: 'synthetic-proof.png', mimeType: 'image/png', buffer: png });
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 940 });
      await page.locator('.checkout-instapay').screenshot({ path: info.outputPath(`manual-proof-selected-${width}.png`), animations: 'disabled', style: '.checkout-transfer-card bdi { visibility: hidden !important; }' });
    }
    const selectedProof = page.getByText('synthetic-proof.png', { exact: true });
    await expect(selectedProof).toBeVisible();
    await expect(page.getByLabel(/^Governorate/)).toHaveValue('');
    await page.getByRole('button', { name: 'Place Order', exact: true }).click();
    await expect(page.getByLabel(/^Governorate/)).toHaveAttribute('aria-invalid', 'true');
    await expect(selectedProof).toBeVisible();
    await page.getByLabel(/^Governorate/).selectOption('cairo');
    await page.getByLabel(/^City \/ Area/).fill('Synthetic city');
    await page.getByLabel(/^Street address/).fill('Synthetic address');
    await page.getByLabel(/^Governorate/).selectOption('giza');
    await page.getByLabel('Delivery option').selectOption('tomorrow');
    await expect(amount.getByRole('button', { name: 'Copy transfer amount' })).toHaveText('EGP 3,100.00');
    await expect(page.getByLabel('Transfer sender name')).toHaveValue('Synthetic sender');
    await expect(selectedProof).toBeVisible();
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 940 });
      await page.locator('.checkout-instapay').screenshot({ path: info.outputPath(`manual-proof-after-address-${width}.png`), animations: 'disabled', style: '.checkout-transfer-card bdi { visibility: hidden !important; }' });
    }
    expect(payments).toHaveLength(0);
    let order;
    let observedSubmissions = 0;
    await page.route('**/api/v1/commerce/orders', async route => {
      if (route.request().method() !== 'POST') return route.continue();
      observedSubmissions++;
      const response = await route.fetch();
      order = (await data(response)).order;
      await route.fulfill({ response, status: 503, json: { error: { code: 'FIXTURE_LOST_RESPONSE' } } });
    });
    await page.getByRole('button', { name: 'Place Order', exact: true }).click();
    const recover = page.getByRole('button', { name: 'Check submission status' });
    await expect(recover).toBeVisible();
    const recovered = page.waitForResponse(response => response.url().includes('/checkout/submissions/') && response.ok());
    await recover.click();
    expect((await data(await recovered)).order.id).toBe(order.id);
    expect(observedSubmissions).toBe(1);
    expect(order.paymentState).toBe('awaiting_verification');
    expect(order.customer.governorate).toBe('giza');
    expect(order.delivery.method).toBe('tomorrow');
    expect(order.checkoutPayment).toMatchObject({ amountPiastres: 310000 });
    expect(order.checkoutPayment.reference).toBeUndefined();
    const orderPath = '/admin/commerce/orders/' + order.id;
    let current = (await data(await admin.request.get(api + orderPath))).order;
    const proof = current.proofs[0];
    const privateProof = await admin.request.get(api + orderPath + '/proof');
    expect(privateProof.ok()).toBe(true);
    expect(privateProof.headers()['content-type']).toContain('image/png');
    expect(await privateProof.body()).toEqual(png);
    expect((await context.request.get(api + orderPath + '/proof')).status()).toBe(403);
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

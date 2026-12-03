import { expect, test } from '@playwright/test';
import { detail, mockCatalog } from './catalog-fixtures.js';
import { cartWithProduct, commerceOrder, fillCheckout, mockCommerce } from './commerce-fixtures.js';

const extra = { kind: 'product', id: '710000000000000000000061', name: 'Fixture chocolates', available: true, pricePiastres: 2100, maxQuantity: 2, imageUrl: 'https://fixture.invalid/extra.svg' };
const gift = { ...detail, variants: [], requiresOptions: false, shortDescription: 'Hand-wrapped gift fixture.',
  contents: [{ label: 'Fixture roses', quantity: 2 }],
  personalization: { fields: [{ key: 'gift_message', label: 'Gift message', type: 'textarea', maxLength: 300 }] },
  mainImageUrl: detail.galleryUrls[1], signatureAddOns: { maxPerBox: 2, items: [extra] } };

test('signature product keeps gallery order, full image keyboard controls and compact purchase options', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await mockCatalog(page, { product: gift });
  await page.goto('/products/' + gift.slug);
  await expect(page.getByRole('heading', { name: gift.name, level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'View image 2' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Previous product image' }).click();
  await expect(page.getByRole('button', { name: 'View image 1' })).toHaveAttribute('aria-pressed', 'true');
  const inspect = page.getByRole('button', { name: 'View full image' });
  await inspect.click();
  const dialog = page.getByRole('dialog', { name: gift.name });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: /Close/ })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('button', { name: /Close/ })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(inspect).toBeFocused();
  await inspect.click();
  await expect(dialog).toBeVisible();
  const bounds = await dialog.boundingBox();
  await page.mouse.click(bounds.x / 2, bounds.y + 20);
  await expect(dialog).toHaveCount(0);
  await page.getByText("What's inside",{exact:true}).click();
  await expect(page.getByText('Fixture roses')).toBeVisible();
  await page.getByLabel('Gift message').fill('أهلاً\nمع الحب');
  const extrasTrigger = page.getByRole('button', { name: 'Choose your extras' });
  await extrasTrigger.click();
  const extrasDialog = page.getByRole('dialog', { name: 'Choose your extras' });
  await extrasDialog.getByRole('button', { name: 'Add one ' + extra.name }).click();
  await page.keyboard.press('Escape');
  await expect(extrasTrigger).toBeFocused();
  await extrasTrigger.click();
  await expect(extrasDialog.getByLabel('Per box for ' + extra.name)).toHaveText('0');
  await extrasDialog.getByRole('button', { name: 'Add one ' + extra.name }).click();
  await extrasDialog.getByRole('button', { name: 'Add one ' + extra.name }).click();
  await extrasDialog.getByRole('button', { name: 'Save extras' }).click();
  await expect(page.getByText('Estimated total')).toBeVisible();
  const options = page.getByRole('form', { name: 'Product options' });
  await expect(options.getByRole('button', { name: 'Add to Cart' })).toBeEnabled();
  await expect(options.getByRole('link', { name: 'Ask on WhatsApp' })).toHaveAttribute('href', /wa\.me/);
  await expect(options.getByRole('button', { name: 'Add Engraving' })).toHaveCount(0);
  for (const width of [320, 390, 440, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 860 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  expect(errors).toEqual([]);
});

test('missing responsive derivative falls back to the original and keeps full image inspection', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 850 });
  const derivative = 'https://fixture.invalid/missing-400.webp';
  const original = gift.mainImageUrl;
  await mockCatalog(page, { product: { ...gift, mainImageResponsive: {
    width: 900, height: 800, sources: [{ url: derivative, width: 400 }, { url: original, width: 900 }],
  } } });
  let requests = 0;
  await page.route(derivative, route => { requests++; return route.fulfill({ status: 404, body: '' }); });
  await page.goto('/products/' + gift.slug);
  const image = page.locator('img[fetchpriority="high"]');
  await expect(image).toHaveAttribute('height', '800');
  await expect.poll(() => image.evaluate(node => node.naturalWidth && node.currentSrc)).toBe(original);
  expect(requests).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'View full image' }).click();
  await expect(page.getByRole('dialog').locator('img')).toHaveAttribute('src', original);
});

test('cart editing keeps extras on their gift and updates the grouped price', async ({ page }) => {
  const cart = cartWithProduct(gift);
  const item = cart.items[0];
  const selection = { kind: 'product', id: extra.id, quantity: 1 };
  const snapshot = { ...selection, name: extra.name, quantityPerBox: 1, unitPricePiastres: extra.pricePiastres };
  Object.assign(item, { addOnHost: true, addOnEditToken: 'a'.repeat(64), addOns: [selection], addOnItems: [snapshot],
    unitPricePiastres: item.unitPricePiastres + extra.pricePiastres, lineTotalPiastres: item.lineTotalPiastres + extra.pricePiastres });
  cart.subtotalPiastres += extra.pricePiastres;
  const fixture = await mockCommerce(page, { cart, product: gift, checkoutEnabled: true });
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/cart');
  const line = page.getByRole('article', { name: gift.name });
  await expect(line.getByText(extra.name, { exact: true })).toBeVisible();
  const edit = line.getByRole('button', { name: 'Edit extras' });
  await edit.click();
  const modal = page.getByRole('dialog', { name: 'Edit gift extras' });
  await modal.getByRole('button', { name: 'Remove all extras' }).click();
  await modal.getByRole('button', { name: 'Save extras' }).click();
  await expect(modal).toHaveCount(0);
  await expect(edit).toBeFocused();
  await expect(line.getByText(extra.name, { exact: true })).toHaveCount(0);
  expect(fixture.state.cart.items).toHaveLength(1);
  expect(fixture.state.cart.items[0].lineTotalPiastres).toBe(gift.pricePiastres);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('admin can read saved extras and confirm the requested date by revision', async ({ page }) => {
  const saved = { ...commerceOrder, delivery: { method: 'scheduled', date: '2026-12-05', state: 'requested' },
    lines: [{ ...commerceOrder.lines[0], addOnItems: [{ kind: 'product', id: extra.id, name: extra.name, quantityPerBox: 1, quantity: 1, unitPricePiastres: 2100 }] }] };
  const fixture = await mockCommerce(page, { role: 'admin', order: saved });
  await page.goto('/admin/orders/' + saved.id);
  await expect(page.getByText(extra.name, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Confirm requested date' }).click();
  await expect(page.getByText('Confirmed delivery', { exact: true })).toBeVisible();
  expect(fixture.state.order.revision).toBe(saved.revision + 1);
  await page.setViewportSize({ width: 390, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('unpriced signature gifts show an enquiry and no payable order action', async ({ page }) => {
  await mockCatalog(page, { product: { ...gift, pricePiastres: null, priceApproved: false, orderingAvailable: false, browseOnly: true } });
  await page.goto('/products/' + gift.slug);
  const options = page.getByRole('form', { name: 'Product options' });
  await expect(page.getByText('Price on Request', { exact: true }).first()).toBeVisible();
  const enquiry = options.getByRole('link', { name: 'Enquire on WhatsApp' });
  const url = new URL(await enquiry.getAttribute('href'));
  expect(url.searchParams.get('text')).toContain(gift.name);
  expect(url.searchParams.get('text')).toContain('/products/' + gift.slug);
  await expect(options.getByRole('button', { name: 'Add to Cart' })).toHaveCount(0);
});

test('checkout uses canonical date choices and confirms a request after COD submission', async ({ page }) => {
  const deliveryChoices = [{ method: 'same_day', date: '2026-11-30' }, { method: 'tomorrow', date: '2026-12-01' },
    { method: 'scheduled', date: '2026-12-02' }, { method: 'scheduled', date: '2026-12-04' }];
  const fixture = await mockCommerce(page, { checkoutEnabled: true, cart: cartWithProduct(), deliveryChoices });
  await page.goto('/checkout');
  await fillCheckout(page);
  await page.getByLabel('Delivery option').selectOption('scheduled');
  await page.getByLabel('Requested date').selectOption('2026-12-04');
  await expect(page.getByLabel('Requested date').locator('option')).toHaveCount(2);
  for (const width of [320, 390, 440, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 860 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  await page.getByRole('button', { name: 'Place Order', exact: true }).click();
  await expect(page.getByText('Requested delivery', { exact: true })).toBeVisible();
  await expect(page.getByText('4 December 2026', { exact: true })).toBeVisible();
  const order = fixture.calls.find(call => call.path === '/commerce/orders' && call.method === 'POST');
  expect(order.body.delivery).toEqual({ method: 'scheduled', date: '2026-12-04' });
});

import { expect, test } from '@playwright/test';
import { commerceOrder, mockCommerce } from './commerce-fixtures.js';
import { chooseOption } from './select-option.js';

const widths = [320, 390, 440, 768, 1024, 1440];
const extras = [
  { kind: 'product', id: '1', name: 'Wrapped chocolates', variantLabel: 'Dark / Gold', quantity: 6, quantityPerBox: 2, unitPricePiastres: 11000 },
  { kind: 'product', id: '2', name: 'A long fixture name with a VeryLongUnbrokenCustomizationLabel', quantity: 3, quantityPerBox: 1, priceState: 'pending' },
  { kind: 'product', id: '3', name: 'Gift keepsake', quantity: 3, quantityPerBox: 1, priceState: 'pending', resolution: { state: 'accepted', unitPricePiastres: 2500 } },
  { kind: 'product', id: '4', name: 'Gift ribbon', quantity: 3, quantityPerBox: 1, priceState: 'pending', resolution: { state: 'removed' } },
];
const order = { ...commerceOrder, lines: [
  { ...commerceOrder.lines[0], kind: 'product', quantity: 3, mainImageUrl: '/media/tap-wrap-gift-box-poster.webp',
    addOnItems: extras, customization: { templateName: 'Gift configuration', selections: Array.from({ length: 5 }, (_, index) => ({ label: `Detail ${index + 1}`, quantity: 1 })) } },
  { ...commerceOrder.lines[0], name: 'Historical item without extras' },
  { ...commerceOrder.lines[0], name: 'Historical item with one extra',
    addOnItems: [{ ...extras[0], quantity: 1, quantityPerBox: 1 }] },
] };
const discount = { _id: '710000000000000000000080', revision: 2, name: 'Fixture offer', code: 'OFFER10', active: true,
  kind: 'percentage', value: 1000, categoryIds: ['710000000000000000000010'] };

test('order and editor screenshot evidence', async ({ page }, info) => {
  test.setTimeout(120000);
  const fixture = await mockCommerce(page, { role: 'customer', order, discount });
  async function capture(selector, name) {
    await page.evaluate(() => document.fonts.ready);
    await page.locator(selector).first().screenshot({ path: info.outputPath(name + '.png'), animations: 'disabled',
      style: '.admin-header-stack, .site-header { visibility: hidden !important; }' });
  }
  for (const role of ['customer', 'admin']) {
    fixture.state.user.role = role;
    await page.goto(`${role === 'admin' ? '/admin' : ''}/orders/${order.id}`);
    const item = page.locator('.commerce-cart-item').first();
    await expect(item).toBeVisible();
    const withoutExtras = page.locator('.commerce-cart-item').filter({ hasText: 'Historical item without extras' });
    const withOneExtra = page.locator('.commerce-cart-item').filter({ hasText: 'Historical item with one extra' });
    await expect(withoutExtras.locator('.purchased-extras')).toHaveCount(0);
    await expect(withOneExtra.locator('summary')).toHaveText('Gift extras (1)');
    await expect(withOneExtra.locator('.purchased-extras li').first()).toBeHidden();
    const thumbnail = item.locator('.commerce-order-photo');
    await expect.poll(() => thumbnail.evaluate(node => node.naturalWidth)).toBeGreaterThan(0);
    for (const width of widths) {
      await page.setViewportSize({ width, height: 950 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      const disclosure = item.locator('details.purchased-extras > summary');
      await expect(disclosure).toHaveText('Gift extras (15)');
      const before = await thumbnail.boundingBox();
      if ([390, 1440].includes(width)) await capture('.commerce-cart-item', `${role}-collapsed-${width}`);
      await disclosure.press('Enter');
      await expect(item.locator('.purchased-extras li').first()).toBeVisible();
      await expect(item.locator('.purchased-extras')).toContainText('Dark / Gold');
      await expect(item.locator('.purchased-extras')).toContainText('Price later');
      await expect(item.locator('.purchased-extras')).toContainText('Agreed');
      await expect(item.locator('.purchased-extras')).toContainText('Removed');
      await expect(item.locator('.purchased-extras')).toContainText('Some extras are awaiting price confirmation.');
      await expect(item.locator('.purchased-extra-detail').filter({ hasText: '2 per box' })).toHaveCount(role === 'admin' ? 1 : 0);
      const after = await thumbnail.boundingBox();
      expect(after.height).toBe(before.height);
      expect(after.height).toBe(after.width);
      expect(after.height).toBeLessThanOrEqual(108);
      if ([390, 1440].includes(width)) await capture('.commerce-cart-item', `${role}-expanded-${width}`);
      await disclosure.press('Space');
      await expect(item.locator('.purchased-extras li').first()).toBeHidden();
    }
  }
  await page.goto('/admin/discounts');
  await page.getByRole('button', { name: 'Edit Fixture offer' }).click();
  await expect(page.getByRole('heading', { name: 'Edit discount' })).toBeVisible();
  const previous = page.getByText('Category restrictions (optional)', { exact: true });
  if (await previous.count()) await previous.click();
  for (const width of widths) {
    await page.setViewportSize({ width, height: 950 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if ([390, 1440].includes(width)) await capture('.v11-discount-eligibility', `admin-discount-eligibility-${width}`);
  }
});

test('touch press releases its styling while selections and keyboard focus remain visible', async ({ browser, page }, info) => {
  const cart = { items: [{ ...order.lines[0], id: 'touch-cart-item', valid: true }], quantity: 3, subtotalPiastres: 75000 };
  const context = await browser.newContext({ baseURL: 'http://127.0.0.1:5191', viewport: { width: 390, height: 844 },
    hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
  const touch = await context.newPage();
  const errors = [];
  touch.on('pageerror', error => errors.push(error.message));
  const background = locator => locator.evaluate(node => getComputedStyle(node).backgroundColor);
  try {
    await mockCommerce(touch, { cart, checkoutEnabled: true });
    await touch.goto('/cart');
    expect(await touch.evaluate(() => [matchMedia('(hover: none)').matches, matchMedia('(pointer: coarse)').matches])).toEqual([true, true]);
    const increase = touch.getByRole('button', { name: /^Increase quantity/ });
    await expect(increase).toBeEnabled();
    const idle = await background(increase);
    await increase.tap();
    await expect(touch.locator('.cart-v2-quantity output')).toHaveText('4');
    await expect(increase).toHaveCSS('background-color', idle);
    const details = touch.locator('.cart-extras summary');
    await details.tap();
    await expect(touch.locator('.cart-extras details')).toHaveAttribute('open', '');
    await touch.locator('.cart-v2-line').screenshot({ path: info.outputPath('touch-cart-after-tap.png') });
    await touch.goto('/checkout');
    const selected = touch.getByRole('radio', { name: /InstaPay/ });
    await selected.tap();
    await expect(selected).toBeChecked();
    await expect(selected.locator('..')).toHaveCSS('background-color', 'rgb(252, 242, 238)');
    await mockCommerce(touch, { role: 'admin', discount });
    await touch.goto('/admin/discounts');
    const search = touch.getByRole('button', { name: 'Search', exact: true });
    await expect(search).toBeEnabled();
    const searchIdle = await background(search);
    await search.tap();
    await expect(search).toHaveCSS('background-color', searchIdle);
    await touch.getByRole('button', { name: 'Edit Fixture offer' }).tap();
    const family = touch.getByRole('checkbox', { name: 'Gift Box Builder' });
    await family.tap();
    await expect(family).toBeChecked();
    expect(errors).toEqual([]);

    await mockCommerce(page, { cart, checkoutEnabled: true });
    await page.goto('/cart');
    expect(await page.evaluate(() => matchMedia('(hover: hover) and (pointer: fine)').matches)).toBe(true);
    const mouseIncrease = page.getByRole('button', { name: /^Increase quantity/ });
    await expect(mouseIncrease).toBeEnabled();
    const mouseIdle = await background(mouseIncrease);
    await mouseIncrease.hover();
    await expect.poll(() => background(mouseIncrease)).not.toBe(mouseIdle);
    await page.mouse.move(0, 0);
    await expect(mouseIncrease).toHaveCSS('background-color', mouseIdle);
    await page.getByRole('button', { name: /^Decrease quantity/ }).focus();
    await page.keyboard.press('Tab');
    await expect(mouseIncrease).toBeFocused();
    await expect(mouseIncrease).toHaveCSS('outline-style', 'solid');
  } finally {
    await context.close();
  }
});

test('Admin can choose eligible families and save the loaded revision', async ({ page }) => {
  const fixture = await mockCommerce(page, { role: 'admin', discount });
  await page.goto('/admin/discounts');
  await page.getByRole('button', { name: 'Edit Fixture offer' }).click();
  const eligibility = page.getByRole('combobox', { name: 'Eligible items and services' });
  await expect(eligibility).toHaveText(/Specific items and services/);
  await page.getByRole('checkbox', { name: 'Signature Boxes' }).check();
  await page.getByRole('checkbox', { name: 'Priced Signature extras' }).check();
  await page.getByRole('button', { name: 'Save discount' }).click();
  await expect.poll(() => fixture.calls.find(call => call.method === 'PATCH' && call.path.endsWith(discount._id))?.body)
    .toMatchObject({ expectedRevision: 2, eligibilityMode: 'restricted', itemFamilies: ['signature', 'extras'], categoryIds: discount.categoryIds });
  await chooseOption(eligibility, 'all');
  await expect(page.getByRole('checkbox', { name: 'Signature Boxes' })).toHaveCount(0);
});

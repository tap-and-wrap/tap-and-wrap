import { chooseOption } from './select-option.js';
import { expect, test } from '@playwright/test';
import { cartWithProduct, commerceProduct, mockCommerce } from './commerce-fixtures.js';
import { giftBoxFixture, beginGiftBox } from './gift-box-fixtures.js';
import { prepareGiftBoxCartPayload, prepareGiftBoxCommerceConfiguration } from '../src/gift-box/commerce-payload.mjs';

const message = 'Private fixture message <b>shown as text</b> 🌹';
const giftLine = (cardMessage = message) => ({ id: '10000000-0000-4000-8000-000000000001', kind: 'gift_box_v2', name: 'Gift Box',
  quantity: 1, valid: true, unitPricePiastres: 96000, lineTotalPiastres: 96000,
  giftBox: { box: { componentId: 'box-2', displayName: 'Fixture Box Two' },
    items: [{ componentId: 'rose-red', category: 'flower', displayName: 'Fixture Red Rose', quantity: 3 },
      { componentId: 'plush-1', category: 'plush', displayName: 'Fixture Plush One', quantity: 1 },
      { componentId: 'chocolate-1', category: 'chocolate', displayName: 'Fixture Chocolate One', quantity: 2 }],
    ribbon: { componentId: 'ribbon-navy', displayName: 'Fixture Navy Ribbon', colorHex: '#203356' },
    giftCard: { selected: true, message: cardMessage }, artwork: { status: 'unavailable' } } });
const mixedCart = () => ({ items: [...cartWithProduct().items, giftLine()], subtotalPiastres: commerceProduct.pricePiastres + 96000, quantity: 2 });
const errors = new WeakMap();
test.beforeEach(({ page }) => { const collected = []; errors.set(page, collected); page.on('pageerror', error => collected.push(error.message)); });
test.afterEach(({ page }) => expect(errors.get(page)).toEqual([]));

const giftCardValue = gift => gift.locator('dt').filter({ hasText: /^Gift card$/ }).locator('+ dd');

for (const width of [320, 390, 768, 1440]) test(`mixed cart presents one configured gift and protects its message at ${width}px`, async ({ page }, info) => {
  await page.setViewportSize({ width, height: 1000 });
  await mockCommerce(page, { cart: mixedCart(), checkoutEnabled: false });
  await page.goto('/cart');
  const gift = page.getByRole('article', { name: 'Gift Box', exact: true });
  await expect(gift.getByRole('heading', { name: 'Gift Box' })).toBeVisible();
  await expect(page.getByRole('heading', { name: commerceProduct.name, exact: true })).toBeVisible();
  const disclosure = gift.getByRole('button', { name: 'View Design Details', exact: true });
  await expect(disclosure).toHaveAttribute('aria-expanded', 'false');
  await expect(gift.getByText(message, { exact: true })).toBeHidden();
  await disclosure.click();
  for (const text of ['Fixture Box Two', 'Fixture Red Rose × 3', 'Fixture Plush One × 1', 'Fixture Chocolate One × 2', 'Fixture Navy Ribbon']) await expect(gift.getByText(text, { exact: true })).toBeVisible();
  await expect(giftCardValue(gift)).toBeVisible();
  await expect(giftCardValue(gift)).toHaveText(message);
  await expect(gift.locator('b')).toHaveCount(0);
  const hideDetails = gift.getByRole('button', { name: 'Hide details', exact: true });
  await expect(hideDetails).toHaveAttribute('aria-expanded', 'true');
  await hideDetails.click();
  await expect(gift.getByText(message, { exact: true })).toBeHidden();
  await expect(gift.getByText('Gift box preview unavailable', { exact: true })).toHaveCount(0);
  await expect(gift.locator('img')).toHaveCount(1);
  await expect(gift.locator('output')).toHaveText('1');
  await expect(gift.locator('.cart-v2-total')).toContainText('EGP 960.00');
  await expect(page.getByRole('link', { name: 'Proceed to Checkout', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Checkout unavailable', exact: true })).toBeDisabled();
  await expect(gift.getByText('View Design Details')).toBeVisible();
  await expect(page.locator('.commerce-summary')).toContainText('1,210.00');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath(`mixed-cart-${width}.png`), fullPage: true });
});

test('a selected Gift Card with no message remains visible in the priced cart line', async ({ page }) => {
  const cart = mixedCart();
  cart.items = [...cartWithProduct().items, giftLine('')];
  await mockCommerce(page, { cart, checkoutEnabled: false });
  await page.goto('/cart');
  const gift = page.getByRole('article', { name: 'Gift Box', exact: true });
  await gift.getByRole('button', { name: 'View Design Details', exact: true }).click();
  await expect(giftCardValue(gift)).toHaveText('Blank card');
  await expect(gift.locator('.cart-v2-total')).toContainText('EGP 960.00');
});

test('gift quantity and removal use existing cart operations while the ordinary product remains intact', async ({ page }) => {
  const fixture = await mockCommerce(page, { cart: mixedCart(), checkoutEnabled: true });
  await page.goto('/cart');
  await page.getByRole('button',{name:'Increase quantity for Gift Box'}).click();
  await expect(page.getByRole('article',{name:'Gift Box'}).locator('output')).toHaveText('2');
  await page.getByRole('button',{name:'Increase quantity for Gift Box'}).click();
  await expect.poll(() => fixture.state.cart.items.find(item => item.kind === 'gift_box_v2').quantity).toBe(3);
  await expect(page.getByRole('article', { name: 'Gift Box' })).toContainText('EGP 2,880.00');
  await page.getByRole('button', { name: 'Remove Gift Box', exact: true }).click();
  await page.getByRole('button',{name:'Remove item',exact:true}).click();
  await expect(page.getByRole('heading', { name: 'Gift Box', exact: true })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: commerceProduct.name, exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Proceed to Checkout', exact: true })).toBeVisible();
  expect(fixture.calls.filter(call => call.method === 'PATCH' && call.path.includes('/cart/items/')).map(call => call.body)).toEqual([{quantity:2},{quantity:3}]);
  expect(fixture.state.cart.items).toHaveLength(1);
  expect(fixture.state.cart.items[0].productId).toBe(commerceProduct._id);
});

test('unavailable saved gift remains visible without invented prices and confirms removal without clearing other items', async ({ page }) => {
  const unavailable = { ...giftLine(), valid: false, unitPricePiastres: null, lineTotalPiastres: null,
    error: 'A selected gift component is unavailable. Review your selection.', errorCode: 'GIFT_BOX_COMPONENT_UNAVAILABLE',
    giftBox: { ...giftLine().giftBox, artwork: { status: 'historical_unavailable' } } };
  await mockCommerce(page, { cart: { ...mixedCart(), items: [...cartWithProduct().items, unavailable], subtotalPiastres: commerceProduct.pricePiastres } });
  await page.goto('/cart');
  const gift = page.getByRole('article', { name: 'Gift Box' });
  await expect(gift.getByRole('alert')).toHaveText(unavailable.error);
  await expect(gift.getByRole('button',{name:'Increase quantity for Gift Box'})).toBeDisabled();
  await expect(gift.locator('.cart-v2-total')).toContainText('Unavailable');
  await expect(gift.getByText(/per completed gift box/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Clear cart', exact: true })).toHaveCount(0);
  await gift.getByRole('button',{name:'Remove Gift Box',exact:true}).click();
  await page.getByRole('button',{name:'Remove item',exact:true}).click();
  await expect(gift).toHaveCount(0);
  await expect(page.getByRole('heading',{name:commerceProduct.name,exact:true})).toBeVisible();
});

test('ordinary historical product row keeps its original link, price and quantity control', async ({ page }) => {
  await mockCommerce(page, { cart: cartWithProduct(), checkoutEnabled: true });
  await page.goto('/cart');
  await expect(page.getByRole('heading',{name:commerceProduct.name,exact:true})).toBeVisible();
  await expect(page.getByRole('link',{name:`View ${commerceProduct.name}`,exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:`Increase quantity for ${commerceProduct.name}`})).toBeEnabled();
  await expect(page.getByRole('link', { name: 'Proceed to Checkout', exact: true })).toBeVisible();
  await expect(page.getByText(/Gift-box checkout is unavailable/)).toHaveCount(0);
});

test('login reports unavailable guest items that could not be transferred', async ({ page }) => {
  const fixture = await mockCommerce(page, { cart: mixedCart() });
  await page.route('**/api/v1/commerce/cart/merge', route => route.fulfill({ headers: {
    'access-control-allow-origin': 'http://127.0.0.1:5191', 'access-control-allow-credentials': 'true',
    'access-control-allow-headers': 'content-type,x-csrf-token,x-tracking-consent', 'access-control-allow-methods': 'POST,OPTIONS',
  }, ...(route.request().method() === 'OPTIONS' ? { status: 204 } : { json: { ok: true, data: { cart: fixture.state.cart, skipped: 2 } } }) }));
  await page.goto('/login');
  await page.getByLabel('Email Address', { exact: true }).fill('isolated@example.test');
  await page.getByLabel('Password', { exact: true }).fill('isolated-password-for-tests');
  await page.getByRole('button', { name: 'Log In', exact: true }).click();
  await expect(page.getByText('You are signed in. 2 unavailable guest items could not be transferred. Review your cart.', { exact: true })).toBeVisible();
});

test('builder review stays closed and does not invoke cart APIs when selections are prepared', async ({ page }) => {
  const fixture = await giftBoxFixture(page);
  await beginGiftBox(page);
  await page.getByRole('button', { name: 'Finishing Touches', exact: false }).click();
  await page.getByRole('button', { name: 'Choose Fixture ribbon-cream-ivory', exact: true }).click();
  await page.getByRole('button', { name: 'Next: Review', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Review your gift', exact: true })).toBeVisible();
  await expect(page.getByText('Online ordering for this gift is currently unavailable.', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add Your Gift to Cart', exact: true })).toBeDisabled();
  expect(fixture.calls.filter(call => call.path.endsWith('/requests'))).toHaveLength(0);
  expect(fixture.state.cart.items).toHaveLength(0);
});

const arrangement = () => ({ boxId: 'box-2', ribbonId: 'ribbon-navy', cardEnabled: true, message: 'Private fixture card 🌹',
  instances: [{ id: '20000000-0000-4000-8000-000000000001', componentId: 'rose-red', x: .2, y: .3,
    height: .1, anchorOffsetY: .5, layerBase: 20, placementZone: 'inside', regionId: 'synthetic-floor', zone: 'layout-study' }] });

test('direct-cart draft serializes chocolates beside boxes without claiming fit or allowing roses there', () => {
  const state = arrangement();
  state.instances.push({ id: '20000000-0000-4000-8000-000000000002', componentId: 'chocolate-1',
    x: 1.1, y: .46, height: .12, anchorOffsetY: .5, layerBase: 20,
    placementZone: 'beside', regionId: 'beside-plush-proposal', zone: 'layout-study' });
  const before = structuredClone(state);
  const configuration = prepareGiftBoxCommerceConfiguration(state, { cardId: 'gift-card-1' });
  expect(configuration.placements.find(item => item.componentId === 'chocolate-1')).toMatchObject({
    zone: 'beside', regionId: 'beside-plush-proposal',
  });
  expect(configuration.selection.items).toContainEqual({ componentId: 'chocolate-1', quantity: 1 });
  expect(state).toEqual(before);
  expect(JSON.stringify(configuration)).not.toMatch(/pricePiastres|approvedBy|physicalFitApproved/);
  expect(() => prepareGiftBoxCommerceConfiguration({ ...state,
    instances: [{ ...state.instances[0], placementZone: 'beside' }] }, { cardId: 'gift-card-1' })).toThrow();
});

test('builder serializer reuses selections and individual placement associations without amounts or identity claims', () => {
  const state = arrangement(), before = structuredClone(state);
  const payload = prepareGiftBoxCartPayload(state, { cardId: 'gift-card-1', quantity: 2, operationKey: '30000000-0000-4000-8000-000000000001' });
  expect(Object.keys(payload).sort()).toEqual(['configuration', 'kind', 'operationKey', 'quantity']);
  expect(payload.kind).toBe('gift_box_v2');
  expect(payload.configuration.selection).toEqual({ boxId: 'box-2', items: [{ componentId: 'rose-red', quantity: 1 }], ribbonId: 'ribbon-navy', giftCard: { componentId: 'gift-card-1', message: state.message } });
  expect(payload.configuration.placements[0]).toMatchObject({ instanceId: state.instances[0].id, componentId: 'rose-red', zone: 'inside', regionId: 'synthetic-floor' });
  expect(payload.configuration.placements[0].x).toBeCloseTo(1 / 6);
  expect(JSON.stringify(payload)).not.toMatch(/pricePiastres|configurationId|inventoryQuantity|approved/);
  expect(state).toEqual(before);
  expect(Object.isFrozen(payload.configuration.placements[0])).toBe(true);
});

test('builder serializer rejects unfinished arrangements, malformed ribbons, malformed Unicode and invalid retry envelopes', () => {
  for (const patch of [{ ribbonId: 'unknown' }, { boxId: 'plush-1' }, { message: '🌹'.repeat(501) }]) expect(() => prepareGiftBoxCommerceConfiguration({ ...arrangement(), ...patch }, { cardId: 'gift-card-1' })).toThrow();
  const unplaced = arrangement(); unplaced.instances[0].x = null;
  expect(() => prepareGiftBoxCommerceConfiguration(unplaced, { cardId: 'gift-card-1' })).toThrow();
  const duplicate = arrangement(); duplicate.instances.push({ ...duplicate.instances[0] });
  expect(() => prepareGiftBoxCommerceConfiguration(duplicate, { cardId: 'gift-card-1' })).toThrow();
  for (const quantity of [0, 1.5, '2', 100]) expect(() => prepareGiftBoxCartPayload(arrangement(), { cardId: 'gift-card-1', quantity, operationKey: '30000000-0000-4000-8000-000000000001' })).toThrow();
  expect(() => prepareGiftBoxCartPayload(arrangement())).toThrow();
});


test('ready gift-box review adds a complete configuration with one operation key', async ({ page }) => {
  const fixture = await giftBoxFixture(page, { directCommerceEnabled: true });
  let sent = null;
  await page.route('**/api/v1/commerce/cart/operations/*', route => route.fulfill({
    headers: { 'access-control-allow-origin': 'http://127.0.0.1:5191',
      'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'content-type,x-csrf-token',
      'access-control-allow-methods': 'GET,POST,OPTIONS' },
    json: { ok: true, data: { applied: false } },
  }));
  await page.route('**/api/v1/commerce/cart/items', route => {
    const headers = { 'access-control-allow-origin': 'http://127.0.0.1:5191',
      'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'content-type,x-csrf-token',
      'access-control-allow-methods': 'POST,OPTIONS' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    sent = route.request().postDataJSON();
    return route.fulfill({ json: { ok: true, data: { cart: { items: [], subtotalPiastres: 0, quantity: 0 } } }, headers });
  });
  await beginGiftBox(page);
  await page.getByRole('button', { name: 'Finishing Touches', exact: false }).click();
  await page.getByRole('button', { name: 'Choose Fixture ribbon-cream-ivory', exact: true }).click();
  await page.getByRole('button', { name: 'Next: Review', exact: true }).click();
  const button = page.getByRole('button', { name: 'Add Your Gift to Cart', exact: true });
  await expect(button).toBeEnabled();
  await button.click();
  await expect.poll(() => sent?.kind).toBe('gift_box_v2');
  expect(sent.operationKey).toMatch(/^[a-f0-9-]{36}$/i);
  expect(sent.configuration.selection).toMatchObject({ boxId: 'box-2', ribbonId: 'ribbon-cream-ivory' });
  expect(sent.configuration.placements).toEqual([]);
  expect(JSON.stringify(sent)).not.toMatch(/pricePiastres|approvedBy|photoFile|blob:/);
  // The queued add stays on the review page and resolves the immutable key
  // without a forced redirect. The server write must still happen exactly once.
  await expect(page).toHaveURL(/\/customize\/gift-box$/);
  await expect(page.getByText('Gift Box was added to your cart.',{exact:true})).toBeVisible();
  expect(fixture.calls.filter(call => call.path.endsWith('/requests'))).toHaveLength(0);
});

import { test, expect, api, post, cart, image } from './visual-engraving-fixture.js';
import { saveCartItem } from './cart-assertions.js';

const path = '/products/connected-engraving-product';
const historicalText = 'Historical Arabic: بكل الحب';

async function login(context, account) {
  const response = await post(context, '/auth/login', { email: account + '@connected.example.test', password: 'isolated-fixture-password' });
  expect(response.ok()).toBe(true);
}

test('ordinary products retain free personalization while new product engraving stays retired', async ({ page, context }) => {
  const response = await context.request.get(api + '/public' + path);
  const { product } = (await response.json()).data;
  expect(product).not.toHaveProperty('productEngraving');
  const quote = await post(context, '/commerce/product-engraving/quote', { productId: product._id, quantity: 1 });
  expect(quote.status()).toBe(410);
  expect((await quote.json()).error.code).toBe('PRODUCT_ENGRAVING_RETIRED');
  expect((await context.request.get(api + '/commerce/product-engraving/price')).status()).toBe(410);

  await page.goto(path);
  const form = page.getByRole('form', { name: 'Product options' });
  await expect(form.getByRole('button', { name: 'Add Engraving', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Engraving', exact: true })).toHaveAttribute('href', '/customize/laser-engraving');
  await form.getByLabel('Gift message').fill('For Nour');
  await saveCartItem(page, () => form.getByRole('button', { name: 'Add to Cart', exact: true }).click());
  const { items } = await cart(context);
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({ unitPricePiastres: 35000, personalization: { gift_message: 'For Nour' } });
  expect(items[0]).not.toHaveProperty('productEngraving');
});

test('an unconfirmed ordinary personalized add retries the same operation exactly once', async ({ page, context }) => {
  const attempts = [];
  await page.goto(path);
  await page.route('**/commerce/cart/items', async route => {
    if (route.request().method() !== 'POST') return route.continue();
    attempts.push(route.request().postDataJSON());
    if (attempts.length !== 1) return route.continue();
    expect((await route.fetch()).ok()).toBe(true);
    return route.abort('connectionreset');
  });
  const form = page.getByRole('form', { name: 'Product options' });
  await form.getByLabel('Gift message').fill('One gift');
  await form.getByRole('button', { name: 'Add to Cart', exact: true }).click();
  await saveCartItem(page, () => form.getByRole('button', { name: 'Retry same Add to Cart', exact: true }).click());
  expect(attempts).toHaveLength(2);
  expect(attempts[0]).toEqual(attempts[1]);
  expect(attempts[0].operationKey).toMatch(/^[a-f0-9-]{36}$/);
  expect((await cart(context)).items).toHaveLength(1);
});

test('historical text engraving retains saved pricing and explicit owner and admin access', async ({ page, context, browser }, info) => {
  await login(context, 'alice');
  await page.goto('/my-orders');
  const historical = page.getByRole('link', { name: /Order #746381/ });
  const orderPath = await historical.getAttribute('href');
  const savedDesign = api + '/commerce' + orderPath + '/product-engraving/0';
  const saved = (await (await context.request.get(savedDesign)).json()).data.snapshot;
  expect(saved).toMatchObject({ snapshotVersion: 'product-engraving-order-v2', basePricePiastres: 35000, surchargePiastres: 10000, specification: { text: historicalText } });
  const outsider = await browser.newContext();
  try {
    await outsider.request.get(api + '/commerce/cart');
    expect((await outsider.request.get(savedDesign)).status()).toBe(404);
  }
  finally { await outsider.close(); }

  await historical.click();
  await expect(page.locator('.saved-visual-preview .product-text-proof')).toHaveCount(0);
  await page.getByRole('button', { name: 'View saved product design', exact: true }).click();
  await expect(page.locator('.saved-visual-preview .product-text-proof')).toHaveText(historicalText);
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath('historical-order-' + width + '.png') });
  }
  await login(context, 'admin');
  await page.goto('/admin' + orderPath);
  await page.getByRole('button', { name: 'View saved product design', exact: true }).click();
  await expect(page.locator('.saved-visual-preview .product-text-proof')).toHaveText(historicalText);
});

test('a historical visual design retains private artwork and the original download', async ({ page, context, browser }) => {
  await login(context, 'alice');
  await page.goto('/my-orders');
  const historical = page.getByRole('link', { name: /Order #746382/ });
  const orderPath = await historical.getAttribute('href');
  const savedDesign = api + '/commerce' + orderPath + '/product-engraving/0';
  const snapshot = (await (await context.request.get(savedDesign)).json()).data.snapshot;
  expect(snapshot.snapshotVersion).toBe('product-engraving-order-v1');
  const assetId = snapshot.specification.design.layers.find(layer => layer.type === 'image').assetId;
  const filePath = api + '/commerce/uploads/' + assetId + '/content';
  const original = await context.request.get(filePath);
  expect(original.ok()).toBe(true);
  const bytes = await original.body();
  const outsider = await browser.newContext();
  try {
    await outsider.request.get(api + '/commerce/cart');
    expect((await outsider.request.get(savedDesign)).status()).toBe(404);
    expect((await outsider.request.get(filePath)).status()).toBe(404);
  } finally { await outsider.close(); }

  const surface = await image(page);
  await page.route('https://catalog.connected.example.test/**', route => route.fulfill({ body:surface.buffer, contentType:'image/png' }));
  await historical.click();
  await page.getByRole('button', { name:'View saved product design', exact:true }).click();
  await expect(page.locator('.saved-visual-preview .ve-layer')).toHaveCount(2);
  await login(context, 'admin');
  await page.goto('/admin' + orderPath);
  await page.getByRole('button', { name:'View saved product design', exact:true }).click();
  await expect(page.locator('.saved-visual-preview .ve-layer')).toHaveCount(2);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name:'Download original artwork 1', exact:true }).click();
  expect((await download).suggestedFilename()).toBe('engraving-artwork-1.png');
  const adminFile = await context.request.get(api + '/admin/commerce' + orderPath + '/files/' + assetId);
  expect(adminFile.ok()).toBe(true);
  expect(await adminFile.body()).toEqual(bytes);
});

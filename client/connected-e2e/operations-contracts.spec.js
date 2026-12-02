import { test, expect } from '@playwright/test';

const api = 'http://127.0.0.1:' + (process.env.TAP_WRAP_CONTRACT_API_PORT || 4092);
test.beforeEach(async ({ context }) => {
  await context.route('**/*', route => {
    const address = new URL(route.request().url());
    return ['127.0.0.1', 'localhost'].includes(address.hostname) || ['data:', 'blob:'].includes(address.protocol) ? route.continue() : route.abort();
  });
});
async function login(page, name, destination) {
  destination = destination.replace('/admin/commerce/orders/', '/admin/orders/').replace('/admin/website/categories', '/admin/categories');
  // Session and owner-scoped cart initialization can remount the login page.
  // The trace showed Bob's email was filled into a form that was then replaced.
  // Synchronize before typing, retaining direct account-switch privacy coverage.
  const initialSession = page.waitForResponse(response => response.request().method() === 'GET'
    && new URL(response.url()).pathname === '/api/v1/auth/me', { timeout: 20_000 });
  const initialCart = page.waitForResponse(response => response.request().method() === 'GET'
    && new URL(response.url()).pathname === '/api/v1/commerce/cart', { timeout: 20_000 });
  await page.goto(`/login?returnTo=${encodeURIComponent(destination)}`);
  const [sessionResponse, cartResponse] = await Promise.all([initialSession, initialCart]);
  expect(sessionResponse.status(), 'Session bootstrap failed.').toBe(200);
  expect(cartResponse.status(), 'Owner-scoped cart bootstrap failed.').toBe(200);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const targetEmail = `${name}@connected.example.test`;
  await page.getByLabel('Email Address').fill(targetEmail);
  await page.getByLabel('Password', { exact: true }).fill('isolated-fixture-password');
  await expect(page.getByLabel('Email Address')).toHaveValue(targetEmail);
  await expect(page.getByLabel('Password', { exact: true })).not.toBeEmpty();
  const pendingLogin = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/v1/auth/login', { timeout: 20_000 });
  await page.getByRole('button', { name: 'Log In', exact: true }).click();
  const loginResponse = await pendingLogin;
  expect(loginResponse.status(), `Login rejected: ${await loginResponse.text()}`).toBe(200);
  try {
    await expect(page).toHaveURL(destination, { timeout: 12_000 });
  } catch (error) {
    const errors = await page.locator('[role="alert"]').allTextContents();
    throw new Error(`Login HTTP 200 but navigation did not complete; URL=${page.url()}; visibleErrors=${JSON.stringify(errors)}; ${error.message}`);
  }
}
async function csrfHeaders(context) {
  const response = await context.request.get(`${api}/api/v1/auth/csrf`); expect(response.ok()).toBeTruthy();
  return { Origin: 'http://127.0.0.1:' + (process.env.TAP_WRAP_CONTRACT_WEB_PORT || 5192), 'x-csrf-token': (await response.json()).data.csrfToken };
}
async function fixtureState(request) {
  const response = await request.get(`${api}/__fixture/state`, { headers: { 'x-fixture-key': 'connected-fixture-only' } });
  expect(response.ok()).toBeTruthy(); return response.json();
}

test('real readiness and correlation diagnostics preserve provider/checkout gates and guest admin denial', async ({ context, page }) => {
  const ready = await context.request.get(`${api}/health/ready`, { headers: { 'X-Request-Id': 'synthetic-secret-do-not-reflect' } });
  expect(ready.status()).toBe(200); expect(ready.headers()['cache-control']).toBe('no-store');
  expect(ready.headers()['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  expect(JSON.stringify(await ready.json())).not.toContain('synthetic-secret');
  const status = await context.request.get(`${api}/api/v1/status`);
  expect((await status.json()).data.checkoutEnabled).toBe(false);
  const checkout = await context.request.get(`${api}/api/v1/commerce/checkout/config`);
  expect((await checkout.json()).data.enabled).toBe(false);
  expect((await context.request.get(`${api}/api/v1/admin/products`)).status()).toBe(401);
  await page.goto('/admin/products');
  await expect(page.getByRole('heading', { name: 'Administrator sign in' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible();
});

test('real public query contract caps pages, counts filtered approvals and drives React EGP filter/history behavior', async ({ context, page }) => {
  const base = `${api}/api/v1/public/products?q=ConnectedCatalogBatch3&sort=price_asc&includePriceRange=false`;
  const first = (await (await context.request.get(`${base}&limit=99`)).json()).data;
  const second = (await (await context.request.get(`${base}&page=2&limit=20`)).json()).data;
  // Explicitly public fixtures include two enquiry-only records; hidden drafts stay excluded.
  expect(first.pagination).toMatchObject({ page: 1, limit: 20, total: 27, pages: 2 });
  expect(second.pagination).toMatchObject({ page: 2, limit: 20, total: 27, pages: 2 });
  expect(first.products).toHaveLength(20); expect(second.products).toHaveLength(7);
  const allProducts = [...first.products, ...second.products];
  const confirmed = allProducts.filter(product => product.priceApproved);
  expect(confirmed.map(product => product.pricePiastres)).toEqual(Array.from({ length: 25 }, (_, index) => 1100 + index * 100));
  const unconfirmed = allProducts.filter(product => product.slug.startsWith('connected-visible-'));
  expect(unconfirmed.map(product => product.slug).sort()).toEqual(['connected-visible-draft', 'connected-visible-hold']);
  for (const product of unconfirmed) {
    expect(product.priceApproved).toBe(false);
    expect(product.pricePiastres).toBeNull();
    expect(product.orderingAvailable).toBe(false);
  }
  for (const product of allProducts) {
    expect(product.galleryKeys).toBeUndefined(); expect(product.galleryUrls).toBeUndefined(); expect(product.customization).toBeUndefined();
    expect(product.mainImageKey).toBeUndefined();
    expect(product.mainImageUrl).toBe(product.priceApproved ? 'https://catalog.connected.example.test/fixtures/catalog.webp' : null);
  }
  const available = (await (await context.request.get(`${base}&availability=available`)).json()).data;
  const soldOut = (await (await context.request.get(`${base}&availability=sold_out`)).json()).data;
  expect(available.pagination.total).toBe(24); expect(soldOut.pagination.total).toBe(1);
  expect(soldOut.products.every(product => product.pricePiastres > 0 && product.businessState === 'out_of_stock')).toBe(true);
  expect(soldOut.products.every(product => product.orderingAvailable === false)).toBe(true);
  expect((await context.request.get(`${base}&minPrice=1500&maxPrice=1200`)).status()).toBe(400);
  expect((await context.request.get(`${base}&minPrice=-1`)).status()).toBe(400);
  const shop = '/shop?q=ConnectedCatalogBatch3&sort=price_asc';
  const cards = page.locator('.catalog-card .catalog-card-link');
  const paths = products => products.map(({ publicPath }) => publicPath);
  const expectCards = async products => {
    await expect(cards).toHaveCount(products.length);
    await expect.poll(() => cards.evaluateAll(links => links.map(link => link.getAttribute('href')))).toEqual(paths(products));
  };
  const browserPage = number => page.waitForResponse(response => {
    const { pathname, searchParams } = new URL(response.url());
    return response.request().method() === 'GET' && pathname === '/api/v1/public/products'
      && searchParams.get('page') === String(number);
  });
  const expectBrowserPage = async (response, expected) => {
    expect(response.status()).toBe(200);
    const query = new URL(response.url()).searchParams;
    expect(Object.fromEntries(query)).toMatchObject({ q: 'ConnectedCatalogBatch3', sort: 'price_asc', limit: '20' });
    expect(query.has('collection')).toBe(false);
    const { data } = await response.json();
    expect(data.pagination).toEqual(expected.pagination);
    expect(paths(data.products)).toEqual(paths(expected.products));
  };
  const initialPage = browserPage(1);
  await page.goto(shop);
  await expectBrowserPage(await initialPage, first);
  await expectCards(first.products);
  const nextPage = browserPage(2);
  await page.getByRole('button', { name: 'Show more', exact: true }).click();
  await expect(page).toHaveURL(shop + '&page=2');
  await expectBrowserPage(await nextPage, second);
  await expectCards(allProducts);
  await expect(page.getByRole('button', { name: 'Show more', exact: true })).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(shop);
  await expectCards(first.products);
  await page.goto(shop + '&page=2');
  await expectCards(second.products);
  await page.goBack();
  await expect(page).toHaveURL(shop);
  await expectCards(first.products);
  await page.locator('details').filter({has:page.locator('summary').filter({hasText:/^Price$/})}).locator('summary').click();
  await page.getByLabel('Minimum price (EGP)', { exact: true }).fill('12.');
  await expect(page.getByLabel('Minimum price (EGP)', { exact: true })).toHaveValue('12.');
  await page.getByLabel('Maximum price (EGP)', { exact: true }).fill('14');
  await page.getByRole('button', { name: 'Apply filters', exact: true }).click();
  await expect(page).toHaveURL(/minPrice=1200/); await expect(page).toHaveURL(/maxPrice=1400/);
  await expect(page.locator('.catalog-card')).toHaveCount(3);
  await page.getByRole('button', { name: 'Clear All', exact: true }).click();
  await expect(page.locator('.catalog-card')).toHaveCount(20);
  expect(new URL(page.url()).searchParams.get('q')).toBe('ConnectedCatalogBatch3');
  expect(new URL(page.url()).searchParams.get('sort')).toBe('price_asc');
  expect(new URL(page.url()).searchParams.has('minPrice')).toBe(false);
});

test('real admin edit preserves conflicts, separates historic status from visibility and needs no price approval', async ({ page, context, request }) => {
  await login(page, 'admin', '/admin/products');
  const fixture = await fixtureState(request);
  const headers = await csrfHeaders(context);
  const created = await context.request.post(`${api}/api/v1/admin/products`, { headers, data: { name: 'Contract stale draft', slug: 'contract-stale-draft', categoryId: fixture.categoryId,
    mainImageKey: 'fixtures/stale.webp', galleryKeys: ['fixtures/stale.webp'], pricePiastres: 3, priceApproved: false, status: 'draft' } });
  expect(created.status()).toBe(201); const product = (await created.json()).data.product;
  await page.goto(`/admin/products/${product._id}/edit`);
  await expect(page.getByLabel('Product name', { exact: true })).toHaveValue('Contract stale draft');
  await page.getByLabel('Product name', { exact: true }).fill('Unsaved local merchant draft');
  const changed = await context.request.patch(`${api}/api/v1/admin/products/${product._id}`, { headers, data: { expectedRevision: product.revision, description: 'Newer synthetic admin edit' } });
  expect(changed.status()).toBe(200); const current = (await changed.json()).data.product;
  const saving = page.waitForResponse(response => response.url().endsWith(`/admin/products/${product._id}`) && response.request().method() === 'PATCH');
  await page.getByRole('button', { name: 'Save changes', exact: true }).click(); expect((await saving).status()).toBe(409);
  await expect(page.getByText('Another editor changed this record. Your unsaved changes are still here.', { exact: false })).toBeVisible();
  await expect(page.getByLabel('Product name', { exact: true })).toHaveValue('Unsaved local merchant draft');
  const persisted = (await (await context.request.get(`${api}/api/v1/admin/products/${product._id}`)).json()).data.product;
  expect(persisted.name).toBe('Contract stale draft'); expect(persisted.description).toBe('Newer synthetic admin edit');
  expect(persisted.pricePiastres).toBe(3); expect(persisted.priceApproved).toBe(false);
  const legacyStatus = await context.request.patch(`${api}/api/v1/admin/products/${product._id}/publication`, { headers, data: { expectedRevision: current.revision, status: 'ready' } });
  expect(legacyStatus.status()).toBe(200);
  const afterLegacy = (await legacyStatus.json()).data.product;
  expect(afterLegacy.visibility).toBe('hidden');
  const browsableDraft = await context.request.get(`${api}/api/v1/public/products/contract-stale-draft`);
  expect(browsableDraft.status()).toBe(404);
  const displayed = await context.request.patch(api + '/api/v1/admin/products/' + product._id, { headers, data: { expectedRevision: afterLegacy.revision, visibility: 'public' } });
  expect(displayed.status()).toBe(200);
  const publicDraft = (await (await context.request.get(api + '/api/v1/public/products/contract-stale-draft')).json()).data.product;
  expect(publicDraft.name).toBe('Contract stale draft');
  expect(publicDraft.priceApproved).toBe(true);
  expect(publicDraft.pricePiastres).toBe(3);
  expect(publicDraft.businessState).toBe('confirm_stock');
  expect(publicDraft.orderingAvailable).toBe(false);
  expect(publicDraft.mainImageKey).toBeUndefined();
  expect(publicDraft.galleryKeys).toBeUndefined();
  const invalidOrigin = await context.request.patch(`${api}/api/v1/admin/products/${product._id}`, { headers: { ...headers, Origin: 'https://unapproved.synthetic.test' }, data: { expectedRevision: current.revision, name: 'Must not persist' } });
  expect(invalidOrigin.status()).toBe(403); expect((await invalidOrigin.json()).error.code).toBe('INVALID_ORIGIN');
});

test('real category editor preserves a stale draft and immutable child relationships after a concurrent rename', async ({ page, context }) => {
  await login(page, 'admin', '/admin/website/categories');
  const headers = await csrfHeaders(context);
  const rootResponse = await context.request.post(`${api}/api/v1/admin/categories`, { headers, data: { name: 'Contract category root', slug: 'contract-category-root', active: true } });
  expect(rootResponse.status()).toBe(201); const root = (await rootResponse.json()).data.category;
  const childResponse = await context.request.post(`${api}/api/v1/admin/categories`, { headers, data: { name: 'Contract category child', slug: 'contract-category-child', parentId: root._id, active: true } });
  expect(childResponse.status()).toBe(201); const child = (await childResponse.json()).data.category;
  await page.reload();
  await page.getByRole('row').filter({ hasText: 'Contract category root' }).getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByLabel('Name', { exact: true }).fill('Unsaved category name');
  const renamed = await context.request.patch(`${api}/api/v1/admin/categories/${root._id}`, { headers, data: { expectedRevision: root.revision, name: 'Newer category name', slug: 'newer-category-slug' } });
  expect(renamed.status()).toBe(200);
  const saving = page.waitForResponse(response => response.url().endsWith(`/admin/categories/${root._id}`) && response.request().method() === 'PATCH');
  await page.getByRole('button', { name: 'Save category', exact: true }).click(); expect((await saving).status()).toBe(409);
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Unsaved category name');
  await expect(page.getByRole('button', { name: 'Reload latest record', exact: true })).toBeVisible();
  const childNow = (await (await context.request.get(`${api}/api/v1/admin/categories/${child._id}`)).json()).data.category;
  expect(childNow.parentId).toBe(root._id);
  const queried = await context.request.get(`${api}/api/v1/admin/categories?parent=newer-category-slug&search=Contract%20category%20child&limit=99`);
  expect(queried.status()).toBe(200); const data = (await queried.json()).data;
  expect(data.pagination.limit).toBe(20); expect(data.categories.map(category => category._id)).toEqual([child._id]);
});

test('real checkout submission lookup is owner-scoped, private and available while new checkout stays disabled', async ({ page, context, request }) => {
  const fixture = await fixtureState(request); const alice = fixture.orders.find(order => order.orderNumber === '234567');
  await login(page, 'alice', '/my-orders');
  const own = await context.request.get(`${api}/api/v1/commerce/checkout/submissions/${alice.checkoutKey}`);
  expect(own.status()).toBe(200); expect(own.headers()['cache-control']).toContain('no-store');
  const data = (await own.json()).data; expect(data.order.orderNumber).toBe('234567');
  expect(JSON.stringify(data)).not.toContain('PRIVATE_OPERATIONAL_NOTE'); expect(JSON.stringify(data)).not.toContain('PRIVATE_LEGACY_OPERATIONAL_NOTE');
  expect(data.order.owner).toBeUndefined(); expect(data.order.paymentProofId).toBeUndefined();
  await login(page, 'bob', '/my-orders');
  const denied = await context.request.get(`${api}/api/v1/commerce/checkout/submissions/${alice.checkoutKey}`);
  expect(denied.status()).toBe(200); expect((await denied.json()).data.order).toBeNull();
  const guest = await request.get(`${api}/api/v1/commerce/checkout/submissions/${alice.checkoutKey}`);
  expect(guest.status()).toBe(200); expect((await guest.json()).data.order).toBeNull();
  const before = (await fixtureState(request)).orderCount;
  const rejected = await context.request.post(`${api}/api/v1/commerce/orders`, { headers: await csrfHeaders(context), data: { checkoutKey: crypto.randomUUID(), paymentMethod: 'cod', customer: {
    name: 'Synthetic disabled customer', email: 'disabled@example.test', phone: '01012345678', governorate: 'cairo', address: '20 Synthetic Fixture Street' } } });
  expect(rejected.status()).toBe(403); expect((await rejected.json()).error.code).toBe('CHECKOUT_DISABLED');
  expect((await fixtureState(request)).orderCount).toBe(before);
});

import { expect, test } from '@playwright/test';
import { cards, detail, mockCatalog } from './catalog-fixtures.js';
import { commerceOrder, commerceProduct, isolatedImageFile, mockCommerce } from './commerce-fixtures.js';
import { initialOccasions } from '../../shared/gifting.mjs';

const held = () => Promise.withResolvers();
const json = (route, data, status = 200) => route.fulfill({
  status,
  headers: { 'Access-Control-Allow-Origin': 'http://127.0.0.1:5191', 'Access-Control-Allow-Credentials': 'true' },
  json: status === 200 ? { ok: true, data } : { ok: false, error: { message: 'Fixture unavailable' } },
});
const top = locator => locator.evaluate(node => node.getBoundingClientRect().top);

for (const fails of [false, true]) {
  test(`cold Home starts site content before React and ${fails ? 'recovers from a failed startup read' : 'reuses the current managed hero'}`, async ({ page }) => {
    const storefront = { headline: 'Current managed headline', desktopHeroUrl: '/media/tap-wrap-desktop-hero-poster.webp', mobileHeroUrl: '/media/tap-wrap-mobile-hero-poster.webp' };
    await page.setViewportSize({ width: 390, height: 844 });
    await mockCatalog(page, { storefront });
    const entry = held();
    await page.route('**/src/main.jsx*', async route => { await entry.promise; await route.continue(); });
    let reads = 0;
    await page.route('**/api/v1/public/site-content', route => {
      reads++;
      return fails && reads === 1 ? json(route, null, 503) : route.fallback();
    });
    const images = [];
    page.on('request', request => { if (request.resourceType() === 'image') images.push(new URL(request.url()).pathname); });
    try {
      const response = page.waitForResponse('**/api/v1/public/site-content');
      await page.goto('/', { waitUntil: 'commit' });
      expect((await response).status()).toBe(fails ? 503 : 200);
      if (!fails) await expect.poll(() => images.filter(path => path === storefront.mobileHeroUrl).length).toBe(1);
      await expect(page.locator('#root main')).toHaveCount(0);
      entry.resolve();
      await expect(page.getByRole('heading', { name: storefront.headline })).toBeVisible();
      await expect.poll(() => page.locator('.studio-hero-picture img').evaluate(node => new URL(node.currentSrc).pathname)).toBe(storefront.mobileHeroUrl);
      expect(reads).toBe(fails ? 2 : 1);
      expect(images.filter(path => path === storefront.mobileHeroUrl)).toHaveLength(1);
      expect(images.filter(path => path === storefront.desktopHeroUrl)).toHaveLength(0);
    } finally { entry.resolve(); }
  });
}

test('a private document has no public startup read before the application loads', async ({ page }) => {
  await mockCatalog(page);
  await page.route('**/src/main.jsx*', route => route.abort());
  const publicReads = [];
  page.on('request', request => { if (request.url().includes('/api/v1/public/')) publicReads.push(request.url()); });
  await page.goto('/login');
  await expect(page.locator('html')).toHaveClass(/tw-booting/);
  expect(await page.evaluate(() => typeof window.__twTakePublicRead)).toBe('undefined');
  expect(publicReads).toHaveLength(0);
});

for (const scenario of [
  { route: '/shop', module: 'ShopPage', api: '/public/products', expected: { collection: 'signature', sort: 'featured', page: '1', limit: '20' } },
  { route: '/shop?collection=other&minPrice=300&sort=price_asc&page=2', module: 'ShopPage', api: '/public/products', expected: { collection: 'other', minPrice: '300', sort: 'price_asc', page: '2', limit: '20' } },
  { route: '/products/' + detail.slug, module: 'ProductPage', api: '/public/products/' + detail.slug, expected: {} },
]) {
  test(`cold ${scenario.route} starts its exact public request before the route module`, async ({ page }) => {
    await mockCatalog(page, scenario.expected.collection === 'other' ? { products: cards.map(card => ({ ...card, commercialCollection: 'other' })) } : {});
    const module = held(), catalogue = held();
    const matches = url => new URL(url).pathname === '/api/v1' + scenario.api;
    const requests = [];
    page.on('response', response => {
      if (matches(response.url()) && response.ok()) requests.push(response.url());
    });
    await page.route(`**/src/pages/${scenario.module}.jsx*`, async route => {
      await module.promise;
      await route.continue();
    });
    await page.route(url => matches(url.href), async route => {
      await catalogue.promise;
      await route.fallback();
    });
    try {
      const started = page.waitForRequest(request => matches(request.url()));
      await page.goto(scenario.route, { waitUntil: 'commit' });
      await expect(page.getByText('Opening page', { exact: true })).toBeAttached();
      const request = await started;
      const params = Object.fromEntries(new URL(request.url()).searchParams);
      expect(params).toEqual(scenario.api === '/public/products' ? { includePriceRange: 'false', ...scenario.expected } : scenario.expected);
      module.resolve();
      catalogue.resolve();
      if (scenario.module === 'ShopPage') await expect(page.locator('.catalog-card').first()).toBeVisible();
      else await expect(page.getByRole('heading', { name: detail.name, exact: true })).toBeVisible();
      expect(requests).toHaveLength(1);
    } finally {
      module.resolve();
      catalogue.resolve();
    }
  });
}

for (const [name, pathname, moduleName, endpoint] of [
  ['Shop', '/shop', 'ShopPage', '/api/v1/public/products'],
  ['Product', '/products/' + detail.slug, 'ProductPage', '/api/v1/public/products/' + detail.slug],
]) test(`leaving a gated cold ${name} route aborts its unused public request`, async ({ page }) => {
  await mockCatalog(page);
  const module = held(), catalogue = held();
  const matches = url => new URL(url).pathname === endpoint;
  await page.route(`**/src/pages/${moduleName}.jsx*`, async route => {
    await module.promise;
    await route.continue();
  });
  await page.route(url => matches(url.href), async route => {
    await catalogue.promise;
    await route.fallback();
  });
  try {
    const request = page.waitForRequest(event => matches(event.url()));
    await page.goto(pathname, { waitUntil: 'commit' });
    await request;
    await expect(page.getByText('Opening page', { exact: true })).toBeAttached();
    const aborted = page.waitForEvent('requestfailed', event => matches(event.url()));
    await page.getByRole('banner').getByRole('link', { name: 'Engraving', exact: true }).click();
    await expect(page).toHaveURL(/\/customize\/laser-engraving$/);
    expect((await aborted).failure()?.errorText).toMatch(/ABORTED/);
  } finally {
    module.resolve();
    catalogue.resolve();
  }
});

for (const [width, height] of [[320,740],[390,844],[412,823],[440,956],[768,1024],[1440,900]]) {
  test(`Shop reserves loading geometry at ${width}×${height}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    const products = held(), occasions = held(), module = held();
    await mockCatalog(page, { beforeList: () => products.promise, cardImageUrl: '/media/tap-wrap-gift-box-poster.webp' });
    await page.route('**/public/occasions', async route => {
      await occasions.promise;
      return json(route, { occasions: initialOccasions });
    });
    await page.route('**/src/pages/ShopPage.jsx*', async route => {
      await module.promise;
      return route.continue();
    });
    await page.addInitScript(() => {
      window.shopShifts = [];
      new PerformanceObserver(list => {
        for (const shift of list.getEntries()) if (!shift.hadRecentInput) window.shopShifts.push(shift.value);
      }).observe({ type: 'layout-shift', buffered: true });
    });
    try {
      if (width === 1440) {
        await page.goto('/about');
        await page.getByRole('banner').getByRole('link', { name: 'Shop All', exact: true }).click();
      } else await page.goto('/shop', { waitUntil: 'commit' });
      await expect(page.getByText('Opening page', { exact: true })).toBeAttached();
      await expect.poll(() => top(page.getByRole('contentinfo'))).toBeGreaterThanOrEqual(height);
      module.resolve();
      await expect(page.getByRole('searchbox', { name: 'Search products by name' })).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const results = page.locator('.catalog-shop-layout');
      const tools = page.locator('.catalog-mobile-tools');
      const before = await top(results);
      const toolsBefore = width < 980 ? await top(tools) : null;
      if (width === 412) await page.screenshot({ path: info.outputPath('shop-loading-412.png') });
      if (width < 440) {
        products.resolve();
        await expect(page.locator('.catalog-card')).toHaveCount(20);
        occasions.resolve();
      } else {
        occasions.resolve();
        await expect(page.getByRole('navigation', { name: 'Filter by occasion' })).toBeVisible();
        products.resolve();
      }
      await expect(page.getByRole('navigation', { name: 'Filter by occasion' })).toBeVisible();
      await expect(page.locator('.catalog-card')).toHaveCount(20);
      const after = await top(results);
      expect(Math.abs(after - before)).toBeLessThanOrEqual(2);
      if (toolsBefore !== null) expect(Math.abs(await top(tools) - toolsBefore)).toBeLessThanOrEqual(2);
      await expect(page.locator('.catalog-card img[fetchpriority=high]')).toHaveCount(1);
      await expect(page.locator('.catalog-card img').first()).toHaveAttribute('loading', 'eager');
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const shifts = await page.evaluate(() => window.shopShifts);
      await info.attach('shop-layout', { body: JSON.stringify({ before, after, shifts }), contentType: 'application/json' });
      expect(shifts.reduce((sum, shift) => sum + shift, 0)).toBeLessThanOrEqual(.1);
      if (width === 412) {
        await page.screenshot({ path: info.outputPath('shop-settled-412.png') });
        const distantImage = page.locator('.catalog-card img').last();
        await expect(distantImage).not.toHaveAttribute('src');
        await distantImage.scrollIntoViewIfNeeded();
        await expect.poll(() => distantImage.evaluate(image => image.naturalWidth)).toBeGreaterThan(0);
      }
    } finally {
      products.resolve();
      occasions.resolve();
      module.resolve();
    }
  });
}

for (const failed of [false, true]) test(`Shop releases occasion space on ${failed ? 'error' : 'empty data'}`, async ({ page }) => {
  const occasions = held();
  await mockCatalog(page, { products: cards });
  let unavailable = failed;
  await page.route('**/public/occasions', async route => {
    await occasions.promise;
    return unavailable ? json(route, null, 503) : json(route, { occasions: failed ? [{ ...initialOccasions[0], name: 'A long merchant-controlled celebration label' }] : [] });
  });
  try {
    await page.goto('/shop');
    await expect(page.locator('.occasion-chips-pending')).toBeAttached();
    occasions.resolve();
    if (failed) {
      const retry = page.getByRole('button', { name: 'Retry occasions' });
      await expect(retry).toBeVisible();
      await expect(page.locator('.occasion-chips-pending')).toHaveCount(0);
      unavailable = false;
      await retry.click();
      await expect(page.getByRole('link', { name: 'A long merchant-controlled celebration label' })).toBeVisible();
    } else {
      await expect(page.getByRole('navigation', { name: 'Filter by occasion' })).toHaveCount(0);
    }
    await expect(page.locator('.occasion-chips-pending')).toHaveCount(0);
    await expect(page.locator('.catalog-card')).toHaveCount(20);
  } finally { occasions.resolve(); }
});

for (const [width, height] of [[320,740],[390,590],[440,956]]) {
  test(`Sticky purchase responds to a direct jump at ${width}×${height}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    const product = { ...commerceProduct, description: 'Fixture gift', customization: null, signatureAddOns: [] };
    await mockCommerce(page, { product });
    const response = held();
    await page.route('**/public/products/' + product.slug, async route => {
      await response.promise;
      await route.fallback();
    });
    const form = page.getByRole('form', { name: 'Product options' });
    const sticky = page.locator('.product-sticky-bar');
    try {
      await page.goto('/products/' + product.slug);
      await expect(page.getByText('Loading product', { exact: true })).toBeAttached();
      await expect.poll(() => top(page.getByRole('contentinfo'))).toBeGreaterThanOrEqual(height);
      await expect(sticky).toHaveCount(0);
    } finally { response.resolve(); }
    await expect(form).toBeAttached();
    await expect(sticky).toHaveCount(0);
    await page.locator('#main-content').evaluate(node => node.focus({ preventScroll: true }));
    await page.keyboard.press('End');
    const button = sticky.getByRole('button', { name: 'Add to Cart' });
    await expect(button).toBeVisible();
    await expect.poll(() => page.evaluate(() => Math.abs(document.documentElement.scrollHeight - innerHeight - scrollY))).toBeLessThanOrEqual(2);
    expect(await button.evaluate(node => {
      const r = node.getBoundingClientRect();
      return r.height >= 44 && r.bottom <= innerHeight && node.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    })).toBe(true);
    if (width === 320) await page.screenshot({ path: info.outputPath('sticky-320.png') });
    await page.keyboard.press('Home');
    await expect.poll(() => page.evaluate(() => scrollY)).toBeLessThanOrEqual(2);
    await expect(sticky).toHaveCount(0);
    await form.getByRole('button', { name: 'Add to Cart' }).scrollIntoViewIfNeeded();
    await expect(form).toBeInViewport();
    await expect(sticky).toHaveCount(0);
    await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
    await expect(button).toBeVisible();
    await page.setViewportSize({ width, height: height - 60 });
    await expect(button).toBeVisible();
    if (width === 320) {
      await page.getByRole('contentinfo').getByRole('link', { name: 'Frequently asked questions' }).click();
      await expect(page).toHaveURL(/\/contact#questions$/);
      await page.goBack();
      await expect(page).toHaveURL(new RegExp('/products/' + product.slug + '$'));
      await expect(button).toBeVisible();
    }
  });
}

test('Admin private artwork is centered and loaded only after View', async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const fileId = 'qa-private-file';
  const order = { ...commerceOrder, files: [{ id: fileId, purpose: 'product_photo' }] };
  await mockCommerce(page, { role: 'admin', order });
  let reads = 0;
  await page.route(`**/commerce/orders/${order.id}/files/${fileId}`, route => {
    reads++;
    return route.fulfill({ body: isolatedImageFile().buffer, contentType: 'image/png', headers: { 'Access-Control-Allow-Origin': 'http://127.0.0.1:5191', 'Access-Control-Allow-Credentials': 'true' } });
  });
  await page.goto('/admin/orders/' + order.id);
  await page.getByText('Customer artwork and other private files', { exact: true }).click();
  expect(reads).toBe(0);
  const open = page.getByRole('button', { name: 'View private file 1', exact: true });
  await open.click();
  const dialog = page.getByRole('dialog', { name: 'Customer artwork 1' });
  await expect(dialog.getByRole('img')).toBeVisible();
  const box = await dialog.boundingBox();
  expect(Math.abs(box.x + box.width / 2 - 720)).toBeLessThan(2);
  expect(Math.abs(box.y + box.height / 2 - 450)).toBeLessThan(2);
  await dialog.screenshot({ path: info.outputPath('private-dialog-desktop.png') });
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(open).toBeFocused();
  expect(reads).toBe(1);
});

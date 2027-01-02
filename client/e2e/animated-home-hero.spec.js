import { expect, test } from '@playwright/test';
import { mockCatalog } from './catalog-fixtures.js';

const preview = '/?previewHero=animated';
const campaign = page => page.getByRole('region', { name: 'Featured gifts' });
const next = hero => hero.getByRole('button', { name: 'Next gift' });
const previous = hero => hero.getByRole('button', { name: 'Previous gift' });
const giftLink = hero => hero.locator('.ah-detail p a');
const shop = hero => hero.getByRole('link', { name: 'Shop Gift Boxes', exact: true });
const builder = hero => hero.getByRole('link', { name: 'Build Your Own', exact: true });

const titles = ['Wrapped with Love', 'Let Love Bloom', 'A Little Extra Love'];
const destinations = [
  'red-velvet-heart-rose-perfume-gift-box',
  'pink-floral-initial-hatbox',
  'teal-teddy-floral-drawer-gift-box',
];

test.beforeEach(async ({ page }) => { await mockCatalog(page); });

test('each scene has its own product link and exactly two CTA buttons with keyboard navigation and wraparound', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(preview);
  const hero = campaign(page);
  for (const [index, title] of titles.entries()) {
    await expect(hero.getByRole('heading')).toHaveText(title);
    await expect(giftLink(hero)).toHaveAttribute('href', '/products/' + destinations[index]);
    await expect(hero.locator('.ah-actions a')).toHaveCount(2);
    await expect(hero.locator('.ah-actions svg')).toHaveCount(0);
    await expect(hero.getByRole('link')).toHaveCount(3);
    await expect(shop(hero)).toHaveAttribute('href', '/shop?collection=signature');
    await expect(builder(hero)).toHaveAttribute('href', '/customize/gift-box');
    const image = hero.locator('.ah-product img');
    await expect.poll(() => image.evaluate(node => node.complete && node.naturalWidth > 0)).toBe(true);
    await expect(hero.locator('.ah-layer img:not([alt=""])')).toHaveCount(0);
    await expect(hero.locator('.ah-art')).toHaveCount(1);
    await next(hero).press('ArrowRight');
    await expect(next(hero)).toBeFocused();
  }
  await expect(hero.getByRole('heading')).toHaveText(titles[0]);
  await previous(hero).click();
  await expect(hero.getByRole('heading')).toHaveText(titles[2]);
});

test('both CTA buttons enter the existing storefront routes', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(preview);
  await shop(campaign(page)).click();
  await expect(page).toHaveURL(/\/shop\?collection=signature$/);
  await expect(page.getByRole('heading', { name: 'Signature Boxes', exact: true })).toBeVisible();
  await page.goBack();
  await builder(campaign(page)).click();
  await expect(page).toHaveURL(/\/customize\/gift-box$/);
  await expect(page.getByRole('heading', { name: /Build Your Gift Box/i, level: 1 })).toBeVisible();
});

test('progress is visual only and autoplay advances after a manual slide change', async ({ page }) => {
  await page.goto(preview);
  const hero = campaign(page);
  await expect(hero).toHaveAttribute('data-running', 'true');
  const rail = hero.locator('.ah-progress');
  await expect(hero.getByRole('group', { name: 'Slide controls' }).getByRole('button')).toHaveCount(2);
  await expect(rail).toHaveAttribute('aria-hidden', 'true');
  await expect(rail.locator('button, [tabindex], [title]')).toHaveCount(0);
  const firstFill = await rail.locator('b').elementHandle();
  await next(hero).click();
  await expect(hero.getByRole('heading')).toHaveText(titles[1]);
  expect(await firstFill.evaluate(node => node.isConnected)).toBe(false);
  const progress = hero.locator('.ah-progress b');
  const elapsed = () => progress.evaluate(el => el.getAnimations()[0]?.currentTime ?? 0);
  expect(await elapsed()).toBeLessThan(1250);
  await expect(progress).toHaveCSS('animation-duration', '6s');
  await rail.click();
  await expect(progress).toHaveCSS('animation-play-state', 'running');
  await expect(hero.getByRole('heading')).toHaveText(titles[2], { timeout: 8500 });
});

test('desktop arrows clear hover after activation and retain keyboard focus styling', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(preview);
  const hero = campaign(page);
  for (const { arrow, title } of [{ arrow: next(hero), title: titles[1] }, { arrow: previous(hero), title: titles[0] }]) {
    const idle = await arrow.evaluate(node => getComputedStyle(node).backgroundColor);
    await arrow.hover();
    await expect.poll(() => arrow.evaluate(node => getComputedStyle(node).backgroundColor)).not.toBe(idle);
    await arrow.click();
    await expect(hero.getByRole('heading')).toHaveText(title);
    await expect(arrow).toHaveAttribute('data-hovered', 'false');
    const released = await arrow.evaluate(node => getComputedStyle(node).backgroundColor);
    await page.mouse.move(1, 1);
    await expect(arrow).toHaveCSS('background-color', released);
  }
  await page.keyboard.press('Tab');
  await expect(next(hero)).toBeFocused();
  expect(await next(hero).evaluate(node => node.matches(':focus-visible') && getComputedStyle(node).outlineStyle !== 'none')).toBe(true);
  await page.keyboard.press('Enter');
  await expect(hero.getByRole('heading')).toHaveText(titles[1]);
});

test.describe('Touch arrow feedback', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test('taps leave the navigation arrows neutral and the progress rail inert', async ({ page }) => {
    await page.goto(preview);
    const hero = campaign(page);
    await expect(hero).toHaveAttribute('data-running', 'true');
    for (const { arrow, title } of [{ arrow: next(hero), title: titles[1] }, { arrow: previous(hero), title: titles[0] }]) {
      await arrow.tap();
      await expect(hero.getByRole('heading')).toHaveText(title);
      await expect(arrow).toHaveAttribute('data-hovered', 'false');
      await expect.poll(() => hero.locator('.ah-arrow').evaluateAll(arrows =>
        getComputedStyle(arrows[0]).backgroundColor === getComputedStyle(arrows[1]).backgroundColor,
      )).toBe(true);
    }
    await hero.locator('.ah-progress').tap();
    await expect(hero.getByRole('heading')).toHaveText(titles[0]);
    await expect(hero.locator('.ah-progress b')).toHaveCSS('animation-play-state', 'running');
  });
});

test('only the first product is discovered before the preview application loads', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let release;
  const entry = new Promise(resolve => { release = resolve; });
  await page.route('**/src/main.jsx', async route => { await entry; await route.continue(); });
  const first = page.waitForRequest('**/media/animated-hero/heart-box-mobile.webp');
  const requests = [];
  page.on('request', request => {
    if (request.url().includes('/media/animated-hero/')) requests.push(new URL(request.url()).pathname);
  });
  try {
    await page.goto(preview, { waitUntil: 'commit' });
    await first;
    expect(requests).toEqual(['/media/animated-hero/heart-box-mobile.webp']);
  } finally {
    release();
  }
  await expect(campaign(page)).toBeVisible();
  await page.goto('/');
  expect(await page.evaluate(() => performance.getEntriesByType('resource').some(entry => entry.name.includes('/media/animated-hero/')))).toBe(false);
});

test('offscreen and hidden-tab states suspend both animation and rotation', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => Boolean(window.heroTestHidden) });
  });
  await page.goto(preview);
  const hero = campaign(page);
  await expect(hero).toHaveAttribute('data-running', 'true');
  const progress = hero.locator('.ah-progress b');
  await page.locator('#home-faq-heading').scrollIntoViewIfNeeded();
  await expect(hero).toHaveAttribute('data-ambient', 'false');
  await expect(progress).toHaveCSS('animation-play-state', 'paused');
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(hero).toHaveAttribute('data-running', 'true');
  await page.evaluate(() => {
    window.heroTestHidden = true;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(hero).toHaveAttribute('data-ambient', 'false');
  await expect(progress).toHaveCSS('animation-play-state', 'paused');
  await page.evaluate(() => {
    window.heroTestHidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(hero).toHaveAttribute('data-running', 'true');
});

test('reduced motion suppresses autoplay, floating and intro while keeping navigation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(preview + '&previewRibbon=1');
  const hero = campaign(page);
  await expect(hero).toHaveAttribute('data-running', 'false');
  await expect(hero.locator('.ah-product img')).toHaveCSS('animation-name', 'none');
  await expect(hero.locator('.ah-progress b')).toHaveCSS('animation-name', 'none');
  await expect(hero.getByRole('button', { name: 'Pause slideshow' })).toHaveCount(0);
  await expect(page.getByTestId('ribbon-opening')).toHaveCount(0);
  await next(hero).click();
  await expect(hero.getByRole('heading')).toHaveText(titles[1]);
});

test('real touch gestures navigate horizontally and permit vertical page scroll', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(preview);
  const hero = campaign(page);
  const stage = await hero.locator('.ah-art').boundingBox();
  const cdp = await context.newCDPSession(page);
  const swipe = async (dx, dy) => {
    const x = Math.round(stage.x + stage.width * .64);
    const y = Math.round(stage.y + stage.height * .6);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    for (let part = 1; part <= 5; part++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx * part / 5, y: y + dy * part / 5 }] });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  await swipe(-105, 5);
  await expect(hero.getByRole('heading')).toHaveText(titles[1]);
  await swipe(105, 5);
  await expect(hero.getByRole('heading')).toHaveText(titles[0]);
  await swipe(5, -155);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(25);
  await expect(hero.getByRole('heading')).toHaveText(titles[0]);
  await expect(page).toHaveURL(/previewHero=animated/);
});

test('a missing cutout preserves the primary link and can recover on the next scene', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/media/animated-hero/heart-box*.webp', route => route.fulfill({ status: 404 }));
  await page.route('**/media/animated-hero/burgundy-rose.webp', route => route.fulfill({ status: 404 }));
  await page.goto(preview);
  const hero = campaign(page);
  await expect(hero.getByText('Gift image unavailable')).toBeVisible();
  await expect(hero.locator('img[src$="burgundy-rose.webp"]')).toBeHidden();
  await expect(giftLink(hero)).toHaveAttribute('href', '/products/' + destinations[0]);
  await next(hero).click();
  await expect(hero.getByText('Gift image unavailable')).toHaveCount(0);
  await expect.poll(() => hero.locator('.ah-product img').evaluate(el => el.naturalWidth)).toBeGreaterThan(0);
});

test('preview retains the approved ribbon and managed content outside the campaign', async ({ page }) => {
  await mockCatalog(page, { storefront: {
    headline: 'Managed hero heading', introduction: 'Managed hero introduction',
    desktopHeroUrl: '/media/tap-wrap-desktop-hero-poster.webp',
    mobileHeroUrl: '/media/tap-wrap-mobile-hero-poster.webp',
    heroAlt: 'Managed photography',
  } });
  await page.goto(preview + '&previewRibbon=1', { waitUntil: 'domcontentloaded' });
  const ribbon = page.getByTestId('ribbon-opening');
  await expect(ribbon).toBeVisible();
  await expect(campaign(page)).toBeVisible();
  await expect(ribbon).toHaveCount(0, { timeout: 5000 });
  await expect(page.getByRole('heading', { name: 'Signature boxes', exact: true })).toBeVisible();
  await page.goto('/');
  await expect(campaign(page)).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Managed hero heading' })).toBeVisible();
  const managed = page.getByRole('img', { name: 'Managed photography' });
  await expect.poll(() => managed.evaluate(el => el.currentSrc)).toMatch(/desktop-hero-poster/);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => managed.evaluate(el => el.currentSrc)).toMatch(/mobile-hero-poster/);
  await managed.dispatchEvent('error');
  await expect(page.locator('.studio-hero-picture img')).toHaveAttribute('src', '/media/tap-wrap-gift-box-poster.webp');
});

for (const width of [320, 375, 390, 440, 768, 1024, 1440, 1920]) {
  test(`all scenes and the original header fit at ${width}px`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewportSize({ width, height: 960 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(preview);
    const hero = campaign(page);
    await expect(page.locator('header .site-logo img')).toHaveAttribute('src', '/tap-wrap-logo.webp');
    const bounds = await hero.boundingBox();
    const header = await page.locator('header.site-header').boundingBox();
    expect(bounds.x).toBeCloseTo(header.x, 0);
    expect(bounds.width).toBeCloseTo(header.width, 0);
    const studio = await page.locator('.home-page > .studio').boundingBox();
    expect(studio.width).toBeCloseTo(Math.min(1360, header.width), 0);
    for (const title of titles) {
      await expect(hero.getByRole('heading')).toHaveText(title);
      for (const selector of ['.ah-product', '.ah-actions', '.ah-controls']) {
        const box = await hero.locator(selector).boundingBox();
        expect(box.width).toBeGreaterThan(0);
        expect(box.x).toBeGreaterThanOrEqual(bounds.x);
        expect(box.x + box.width).toBeLessThanOrEqual(bounds.x + bounds.width + 1);
      }
      const segments = await hero.locator('.ah-progress i').evaluateAll(items => items.map(item => item.getBoundingClientRect().width));
      expect(segments).toHaveLength(3);
      expect(Math.min(...segments)).toBeGreaterThan(width >= 1024 ? 170 : 29);
      expect(Math.max(...segments) - Math.min(...segments)).toBeLessThan(1);
      const shopBox = await shop(hero).boundingBox();
      const builderBox = await builder(hero).boundingBox();
      expect(shopBox.height).toBeCloseTo(builderBox.height, 0);
      expect(shopBox.y).toBeCloseTo(builderBox.y, 0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await next(hero).click();
    }
    expect(errors).toEqual([]);
  });
}

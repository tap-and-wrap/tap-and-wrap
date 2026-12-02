import { test, expect } from '@playwright/test';
import { mockCommerce, commerceProduct, isolatedImageFile } from './commerce-fixtures.js';
import { mockCatalog } from './catalog-fixtures.js';
import { chooseImageFiles } from './media-helpers.js';
import { writeFile } from 'node:fs/promises';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.__mediaFailures = [];
    document.addEventListener('error', event => {
      if (event.target instanceof HTMLVideoElement) window.__mediaFailures.push({ source: event.target.getAttribute('src'), code: event.target.error?.code, message: event.target.error?.message });
    }, true);
  });
});
test.afterEach(async ({ page }, info) => {
  if (info.status === info.expectedStatus) return;
  const failures = await page.evaluate(() => window.__mediaFailures).catch(() => []);
  const state = await page.locator('video').evaluateAll(videos => videos.map(v => ({ label: v.getAttribute('aria-label'), source: v.getAttribute('src'), paused: v.paused, readyState: v.readyState, networkState: v.networkState, videoWidth: v.videoWidth, error: v.error && { code: v.error.code, message: v.error.message }, rect: { top: v.getBoundingClientRect().top, height: v.getBoundingClientRect().height } }))).catch(() => []);
  await info.attach('local-media-state', { body: JSON.stringify(state), contentType: 'application/json' });
  await info.attach('local-media-failures', { body: JSON.stringify(failures), contentType: 'application/json' });
  console.log(JSON.stringify({ localMediaFailures: failures }));
  console.log(JSON.stringify({ localMediaState: state }));
});

const product = { ...commerceProduct, requiresOptions: true, personalization: { requiredBeforePurchase: true, fields: [
  { key: 'photo', label: 'Your photo', type: 'image', required: true, minFiles: 1, maxFiles: 3, maxBytes: 5242880, acceptedMimeTypes: ['image/png', 'image/jpeg', 'image/webp'] },
  { key: 'name', label: 'Gift name', type: 'short_text', required: true, maxLength: 40 },
] } };
async function personalize(page) {
  const fixture = await mockCommerce(page, { product, checkoutEnabled: true });
  await page.goto(`/products/${product.slug}`); await page.getByRole('button', { name: 'Customize This', exact: true }).click();
  await page.getByLabel(/^Gift name/).fill('Keep this name'); return fixture;
}
test('direct native selection, cancellation and replacement preserve the form at 320px', async ({ page }) => {
  const fixture = await personalize(page); await page.setViewportSize({ width: 320, height: 740 });
  const trigger = page.getByRole('button', { name: 'Your photo: Upload Image', exact: true });
  const historyLength = await page.evaluate(()=>history.length);
  for (let i=0;i<2;i++) {
    const event = page.waitForEvent('filechooser'); await trigger.click(); const chooser = await event;
    expect(await chooser.element().getAttribute('capture')).toBe(null);
    expect(await chooser.element().getAttribute('accept')).toBe(null);
    expect(chooser.isMultiple()).toBe(true); await chooser.setFiles([]);
    await expect(page.getByRole('dialog', { name: 'Choose image source' })).toHaveCount(0);
    await expect(page.getByLabel(/^Gift name/)).toHaveValue('Keep this name');
    expect(await page.evaluate(()=>history.length)).toBe(historyLength);
  }
  await chooseImageFiles(page,page,'Your photo',[isolatedImageFile('one.png'),isolatedImageFile('two.png')]);
  await expect(page.getByAltText('Selected your photo 2')).toBeVisible();
  await chooseImageFiles(page,page,'Replace one.png',isolatedImageFile('one.png'));
  await page.getByRole('button',{name:'Remove two.png',exact:true}).click();
  await expect(page.getByAltText('Selected your photo 2')).toHaveCount(0);
  expect(fixture.uploads).toHaveLength(0);
});

test('unsupported HEIC, empty and oversized selections preserve a valid draft and helpful recovery', async ({ page }) => {
  await personalize(page); await chooseImageFiles(page, page, 'Your photo', isolatedImageFile('keep.png'));
  for (const file of [{ name: 'photo.heic', mimeType: 'image/heic', buffer: Buffer.from('unsupported fixture') }, { name: 'empty.png', mimeType: 'image/png', buffer: Buffer.alloc(0) }, { name: 'large.png', mimeType: 'image/png', buffer: Buffer.alloc(5242881) }]) {
    await chooseImageFiles(page, page, 'Replace keep.png', file);
    await expect(page.getByRole('alert')).toContainText(file.name === 'large.png' ? 'MB or smaller' : 'HEIC');
    await expect(page.getByRole('button', { name: 'Remove keep.png', exact: true })).toBeVisible(); await expect(page.getByLabel(/^Gift name/)).toHaveValue('Keep this name');
  }
});
test('a broken local preview can be replaced with a valid image using the same filename', async ({ page }) => {
  const fixture = await personalize(page);
  await chooseImageFiles(page, page, 'Your photo', { name: 'same.png', mimeType: 'image/png', buffer: Buffer.from('not a valid image') });
  await expect(page.getByRole('alert')).toContainText('The file contents are not a supported image');
  await chooseImageFiles(page, page, 'Your photo', isolatedImageFile('same.png'));
  const preview = page.getByAltText('Selected your photo 1');
  await expect(preview).toBeVisible(); await expect.poll(() => preview.evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
  await expect(page.getByRole('alert')).toHaveCount(0); expect(fixture.uploads).toHaveLength(0);
});
test('failed configured photography falls back while both hero links stay usable', async ({ page }) => {
  await mockCatalog(page, {storefront:{desktopHeroUrl:'/media/isolated-missing-picture.webp'}});
  await page.route('**/media/isolated-missing-picture.webp', route => route.abort());
  await page.goto('/');
  const image = page.locator('.studio-hero-picture img');
  await expect(image).toHaveAttribute('src','/media/tap-wrap-gift-box-poster.webp');
  await expect.poll(() => image.evaluate(node => node.naturalWidth)).toBeGreaterThan(0);
  await expect(page.getByRole('link',{name:'Build Your Own',exact:true})).toHaveAttribute('href','/customize/gift-box');
  await expect(page.getByRole('link',{name:'Shop Signature Boxes',exact:true})).toHaveAttribute('href','/shop?collection=signature');
});

test('service films load only when visible, autoplay without controls, and honor reduced motion', async ({ page }) => {
  await mockCatalog(page); await page.goto('/');
  const films=page.locator('.home-service-media video');
  await expect(films.first()).not.toHaveAttribute('src');
  for (const title of ['Build Your Gift Box', 'Laser Engraving']) {
    const video=page.getByLabel(`${title} film`,{exact:true});
    const surface=page.locator('.home-service-media').filter({has:video});
    await video.scrollIntoViewIfNeeded();
    await expect.poll(()=>video.evaluate(v=>v.videoWidth)).toBe(title==='Laser Engraving' ? 360 : 480);
    await expect(surface.getByRole('button')).toHaveCount(0);
    await expect.poll(()=>video.evaluate(v=>v.paused)).toBe(false);
    await page.emulateMedia({reducedMotion:'reduce'});
    await expect.poll(()=>video.evaluate(v=>v.paused)).toBe(true);
    await page.emulateMedia({reducedMotion:'no-preference'});
    await expect.poll(()=>video.evaluate(v=>v.paused)).toBe(false);
  }
  const first=films.first();
  await first.scrollIntoViewIfNeeded();
  await page.evaluate(()=>window.scrollTo(0,0));
  await expect.poll(()=>first.evaluate(v=>v.paused)).toBe(true);
});

test('failed service films preserve their posters and accessible service navigation', async ({ page }) => {
  await mockCatalog(page); await page.goto('/');
  for (const title of ['Build Your Gift Box', 'Laser Engraving']) {
    const video = page.getByLabel(`${title} film`, { exact: true });
    const card = page.locator('article').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
    await video.scrollIntoViewIfNeeded(); await expect(video).toHaveAttribute('src', /\.mp4$/);
    await video.evaluate(node => node.dispatchEvent(new Event('error')));
    const poster = card.locator('.home-service-media img');
    await expect(poster).toBeVisible(); await expect.poll(() => poster.evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
    await expect(card.getByRole('button', { name: new RegExp(`(?:Play|Pause) ${title} video`) })).toHaveCount(0);
    await expect(card.getByRole('link')).toBeVisible();
  }
});
test('trace artifacts never reload storefront and service film autoplay resumes on visibility', async ({ page }, info) => {
  await writeFile(info.outputPath('watcher-probe.html'),'<html>Initial isolated artifact</html>');
  await mockCatalog(page); await page.goto('/');
  let navigations=0;page.on('framenavigated',frame=>{if(frame===page.mainFrame())navigations++;});
  const first=page.getByLabel('Build Your Gift Box film',{exact:true});await first.scrollIntoViewIfNeeded();
  await expect.poll(()=>first.evaluate(v=>v.paused)).toBe(false);
  await writeFile(info.outputPath('watcher-probe.html'),'<html>Isolated trace-style artifact</html>');
  await page.waitForTimeout(1000);expect(navigations).toBe(0);
  for(let repetition=0;repetition<3;repetition++){
    for(const title of ['Build Your Gift Box','Laser Engraving']){
      const video=page.getByLabel(`${title} film`,{exact:true});
      await video.scrollIntoViewIfNeeded();
      await expect.poll(()=>video.evaluate(v=>v.videoWidth)).toBe(title==='Laser Engraving'?360:480);
      await expect.poll(()=>video.evaluate(v=>v.paused)).toBe(false);
      await page.evaluate(()=>window.scrollTo(0,0));
      await expect.poll(()=>video.evaluate(v=>v.paused)).toBe(true);
    }
  }
  expect(navigations).toBe(0);
  expect(await page.evaluate(()=>window.__mediaFailures)).toEqual([]);
});
test('history-restricted browsers still open the native picker without damaging drafts', async ({ page }) => {
  await personalize(page); await page.evaluate(() => { history.pushState = () => { throw new DOMException('Restricted fixture', 'SecurityError'); }; });
  await chooseImageFiles(page,page,'Your photo',isolatedImageFile('history.png'));
  await expect(page.getByAltText('Selected your photo 1')).toBeVisible();
  await expect(page.getByLabel(/^Gift name/)).toHaveValue('Keep this name');
});

test('hero controls remain keyboard accessible while service media never expose play/pause buttons', async ({ page }) => {
  await mockCatalog(page); await page.emulateMedia({reducedMotion:'reduce'});
  for(const width of [1440,768,320]){
    await page.setViewportSize({width,height:900});await page.goto('/');
    const primary=page.getByRole('link',{name:'Shop Signature Boxes',exact:true});
    await primary.focus(); await page.keyboard.press('Tab');
    await expect(page.getByRole('link',{name:'Build Your Own',exact:true})).toBeFocused();
    await page.keyboard.press('Shift+Tab');await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/shop/);await page.goBack();
    for(const title of ['Build Your Gift Box','Laser Engraving']){
      const surface=page.locator('.home-service-media').filter({has:page.getByLabel(title+' film',{exact:true})});
      await surface.scrollIntoViewIfNeeded();
      await expect(surface.getByRole('button')).toHaveCount(0);
      await expect(surface.getByRole('link')).toHaveCount(0);
      await expect(surface.locator('video')).toBeVisible();
      await expect.poll(()=>surface.locator('video').evaluate(v=>v.paused)).toBe(true);
    }
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }
});

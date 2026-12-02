import { expect, test } from '@playwright/test';
import { giftBoxFixture } from './gift-box-fixtures.js';
import { mockCommerce } from './commerce-fixtures.js';

// This suite uses isolated fixtures only. No real carts, uploads or payments.
const message = 'كل سنة وأنت بخير ❤️\nWishing you a lovely day <b>literally</b>!';
const giftBox = {
  box: {componentId:'box-2',displayName:'Fixture gift box'}, items:[],
  ribbon:null, giftCard:{selected:true,message}, personalization:{photoCount:0},
};
const cart = { items:[{
  id:'gift-line-v10',kind:'gift_box_v2',name:'Gift Box',quantity:1,valid:true,
  unitPricePiastres:20000,lineTotalPiastres:20000,giftBox,
}],subtotalPiastres:20000,quantity:1 };
const preview = page => page.locator('[aria-label="Gift card details"]');

for (const width of [320,390,1440]) {
  test(`saved gift-card preview matches cart and checkout at ${width}px`,async({page})=>{
    await page.setViewportSize({width,height:920});
    const fixture = await mockCommerce(page,{cart,checkoutEnabled:true});
    await page.goto('/cart');
    await page.getByRole('button',{name:'View Design Details'}).click();
    await expect(page.locator('.commerce-gift-summary').getByText(message, {exact:true})).toBeVisible();
    await expect(page.locator('.commerce-gift-summary bdi')).toContainText([message]);
    await page.goto('/checkout');
    await expect(preview(page)).toBeVisible();
    await expect(preview(page)).toHaveClass(/tw-gift-card-details--compact/);
    await expect(preview(page).locator('.tw-gift-card-details__value')).toHaveText(message);
    await expect(preview(page).locator('.tw-gift-card-details__value')).toHaveCSS('white-space','pre-wrap');
    await expect(page.locator('.commerce-total')).toContainText('200.00');
    expect(fixture.calls.filter(call => call.method === 'POST' && /\/commerce\/(?:cart\/gift-box|checkout\/payments|orders)/.test(call.path))).toHaveLength(0);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

test('Gift Box review uses the same message proof without adding price twice',async({page})=>{
  await giftBoxFixture(page);
  await page.goto('/customize/gift-box');
  await page.getByRole('button',{name:'Choose Fixture box-2',exact:true}).click();
  await page.getByRole('button',{name:'Finishing Touches',exact:true}).click();
  await page.getByRole('checkbox',{name:'Add a Gift Card'}).check(); await page.getByLabel('Message (optional)').fill(message);
  await expect(page.locator('.gb-live-total strong')).toContainText('20.00');
  await page.getByRole('button',{name:'Next: Review'}).click();
  await expect(preview(page)).toBeVisible();
  await expect(preview(page).locator('.tw-gift-card-details__value')).toHaveText(message);
  await expect(page.locator('.gb-live-total strong')).toContainText('20.00');
});

test('engraving media references protected local poster and video', async ({ page }, info) => {
  const posterPath = '/media/tap-wrap-laser-engraving-poster.webp';
  const videoPath = '/media/tap-wrap-laser-engraving.mp4';
  const engravingPath = '/customize/laser-engraving';
  await page.setViewportSize({ width: 390, height: 600 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await mockCommerce(page);
  await page.goto('/customize');
  await expect(page.getByRole('heading', { name: 'Something made just for them' })).toBeVisible();
  await expect(page.locator('.home-service-media')).toHaveCount(2);

  const [posterResponse, videoResponse] = await Promise.all([
    page.request.get(posterPath),
    page.request.get(videoPath),
  ]);
  expect(posterResponse.status()).toBe(200);
  expect(posterResponse.headers()['content-type']).toMatch(/image\/webp/i);
  expect(videoResponse.status()).toBe(200);
  expect(videoResponse.headers()['content-type']).toMatch(/video\/mp4/i);

  const card = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Laser Engraving', exact: true }) });
  const media = card.locator('.home-service-media');
  const video = media.getByLabel('Laser Engraving film', { exact: true });
  const link = card.getByRole('link', { name: /Laser Engraving.*Explore Engraving/ });
  await expect(link).toHaveAttribute('href', engravingPath);
  await expect(card.getByRole('button', { includeHidden: true })).toHaveCount(0);
  await expect(video).toBeAttached();
  await expect(video).not.toBeInViewport();
  await expect(video).not.toHaveAttribute('src');
  await expect(video).toHaveAttribute('poster', posterPath);

  await media.evaluate(node => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await expect(video).toBeInViewport();
  await expect(video).toHaveAttribute('src', videoPath);
  const videoState = () => video.evaluate(node => ({
    source: node.currentSrc, poster: node.getAttribute('poster'),
    readyState: node.readyState, width: node.videoWidth, height: node.videoHeight,
    paused: node.paused, time: node.currentTime, muted: node.muted,
    inline: node.playsInline, loop: node.loop, controls: node.controls,
  }));
  const before = (await videoState()).time;
  await expect.poll(async () => {
    const state = await videoState();
    return state.readyState >= 2 && state.width > 0 && state.height > 0 && !state.paused && state.time > before;
  }).toBe(true);
  const playing = await videoState();
  expect(playing).toMatchObject({
    source: new URL(videoPath, page.url()).href, poster: posterPath,
    muted: true, inline: true, loop: true, controls: false,
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(async () => (await videoState()).paused).toBe(true);
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  // Fail the real MP4 request in a fresh document and check the decoded poster.
  await page.route(`**${videoPath}`, route => route.abort('failed'));
  const [failedRequest] = await Promise.all([
    page.waitForEvent('requestfailed', {
      predicate: request => new URL(request.url()).pathname === videoPath,
    }),
    (async () => {
      await page.reload();
      // Re-resolve the card while the session bootstrap replaces its initial subtree.
      await expect.poll(() => media.evaluate(node => {
        node.scrollIntoView({ block: 'center', behavior: 'instant' });
        return node.querySelector('video[src], img') !== null;
      })).toBe(true);
    })(),
  ]);
  await expect(video).toHaveCount(0);
  const fallback = media.locator('img');
  await expect(fallback).toBeInViewport();
  await expect(fallback).toHaveAttribute('src', posterPath);
  const posterState = () => fallback.evaluate(node => ({
    source: node.currentSrc, width: node.naturalWidth, height: node.naturalHeight, complete: node.complete,
  }));
  await expect.poll(async () => {
    const state = await posterState();
    return state.complete && state.width > 0 && state.height > 0;
  }).toBe(true);
  await expect(card.getByRole('button', { includeHidden: true })).toHaveCount(0);
  await expect(link).toBeVisible();
  await info.attach('engraving-media', {
    body: JSON.stringify({ playing, reducedMotionPaused: true, fallback: await posterState(), failure: failedRequest.failure().errorText }),
    contentType: 'application/json',
  });
  const { x, y, width, height } = await fallback.boundingBox();
  await page.mouse.click(x + width / 2, y + height / 2);
  await expect(page).toHaveURL(engravingPath);
});

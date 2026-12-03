import { test, expect } from '@playwright/test';
import { cards, adminProduct, mockCatalog } from './catalog-fixtures.js';
import { initialOccasions } from '../../shared/gifting.mjs';

for (const width of [320,390,440,768,1024,1440]) {
  test('studio and shop fit '+width+'px with live text and original logo', async ({page}) => {
    const errors=[];page.on('pageerror',error => errors.push(error.message));
    await page.setViewportSize({width,height:900});
    await page.emulateMedia({reducedMotion:'reduce'});
    await mockCatalog(page);
    await page.goto('/');
    await expect(page.locator('.signature-grid article')).toHaveCount(4);
    const image = page.locator('.studio-hero-picture');
    const heading = page.locator('#home-hero-heading');
    expect(width <= 700 ? (await image.boundingBox()).y < (await heading.boundingBox()).y : (await image.boundingBox()).x > (await heading.boundingBox()).x).toBe(true);
    await expect(page.locator(width <= 700 ? '.occasion-carousel' : '.occasion-grid')).toBeVisible();
    await expect(page.locator('.studio-quotes blockquote[lang="ar-EG"]').first()).toHaveAttribute('dir','rtl');
    await expect(page.locator('header .site-logo img')).toHaveAttribute('src','/tap-wrap-logo.webp');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByRole('link',{name:'Shop Signature Boxes',exact:true}).click();
    await expect(page.locator('h1')).toHaveText('Signature Boxes');
    await expect(page.locator('.catalog-grid article')).toHaveCount(20);
    if (width <= 440) expect(await page.locator('.catalog-grid').evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length)).toBe(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  });
}
test('carousel keys, indicators and horizontal touch do not activate a link until tapped', async ({page,context}) => {
  await page.setViewportSize({width:390,height:850});await page.emulateMedia({reducedMotion:'reduce'});await mockCatalog(page);await page.goto('/');
  const region=page.locator('.occasion-carousel'), stage=region.locator('.occasion-stage');
  const active=region.locator('[data-active=true] a');
  await active.focus();await page.keyboard.press('ArrowRight');await expect(active).toHaveText('Love & Anniversary');await expect(stage).toBeFocused();
  await region.getByRole('button',{name:'Show Graduation'}).click();await expect(active).toHaveText('Graduation');
  await stage.scrollIntoViewIfNeeded();const rect=await stage.boundingBox(), x=Math.round(rect.x+rect.width*.62),y=Math.round(rect.y+rect.height*.5);
  const cdp=await context.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x-72,y:y+3}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await expect(active).toHaveText('Thank You');await expect(page).toHaveURL(/\/$/);
  await expect(stage).toHaveCSS('touch-action','pan-y pinch-zoom');
  await active.click();await expect(page).toHaveURL(/occasion=thank-you/);
});
for (const count of [0,1]) test('carousel handles '+count+' occasion',async ({page}) => {
  await page.setViewportSize({width:320,height:800});await mockCatalog(page,{occasions:initialOccasions.slice(0,count)});await page.goto('/');
  await expect(page.locator('.signature-grid article')).toHaveCount(4);
  await expect(page.locator('.occasion-carousel')).toHaveCount(count);
  await expect(page.getByRole('button',{name:'Next occasion'})).toHaveCount(0);
});
test('show more, filter history, and enquiries stay inside the selected collection',async ({page}) => {
  const extra = {...cards[0],_id:'000000000000000000001111',name:'Other fixture',commercialCollection:'other',pricePiastres:null,priceApproved:false,orderingAvailable:false};
  const fixture=await mockCatalog(page,{products:[...cards,extra]});
  await page.goto('/shop');await page.getByRole('button',{name:'Show more'}).click();
  await expect(page.locator('.catalog-card')).toHaveCount(40);
  await page.getByRole('navigation',{name:'Gift collections'}).getByText('Other Gifts').click();
  const card=page.locator('.catalog-card');await expect(card).toHaveCount(1);await expect(card).toContainText('Price on Request');
  await expect(card.getByRole('link',{name:/View details/i})).toHaveAttribute('href','/products/fixture-gift-1');
  await expect(card.locator('del')).toHaveCount(0);await page.goBack();await expect(card).toHaveCount(40);
  expect(fixture.requests.filter(item=>item.path==='/public/products').every(item=>Number(item.params.limit)<=20)).toBe(true);
});
test('hero uses configured crop per viewport and falls back after an image error',async ({page}) => {
  await mockCatalog(page,{storefront:{desktopHeroUrl:'/media/tap-wrap-desktop-hero-poster.webp',mobileHeroUrl:'/media/tap-wrap-mobile-hero-poster.webp',headline:'Fixture studio'}});
  await page.setViewportSize({width:390,height:850});await page.goto('/');
  const image=page.locator('.studio-hero-picture img');await expect(page.locator('h1')).toHaveText('Fixture studio');
  await expect.poll(()=>image.evaluate(node=>node.currentSrc)).toMatch(/mobile-hero-poster/);
  await page.setViewportSize({width:1440,height:900});await expect.poll(()=>image.evaluate(node=>node.currentSrc)).toMatch(/desktop-hero-poster/);
  await image.dispatchEvent('error');await expect(image).toHaveAttribute('src','/media/tap-wrap-gift-box-poster.webp');
});

test('merchant gifting edits preserve unrelated legacy commerce inputs', async ({page}) => {
  const {saves}=await mockCatalog(page,{role:'admin'});
  await page.goto('/admin/products/'+adminProduct._id+'/edit');
  await page.getByLabel('Short description',{exact:true}).fill('Fixture gift contents');
  await page.getByRole('button',{name:'Save changes',exact:true}).click();
  await expect.poll(() => saves.length).toBe(1);
  expect(saves[0].payload).toEqual({shortDescription:'Fixture gift contents',expectedRevision:adminProduct.revision});
});

test('merchant product editor saves contents labels with known and unknown quantities', async ({page}) => {
  const {saves}=await mockCatalog(page,{role:'admin',adminProduct:{...adminProduct,contents:[],revision:3}});
  await page.goto('/admin/products/'+adminProduct._id+'/edit');
  const contents=page.locator('fieldset[data-validation-field="contents"]');
  await contents.getByRole('button',{name:'Add item',exact:true}).click();
  await contents.getByLabel('Item 1',{exact:true}).fill('Fixture rose');
  await contents.getByLabel('Quantity (optional)',{exact:true}).fill('2');
  await contents.getByRole('button',{name:'Add item',exact:true}).click();
  await contents.getByLabel('Item 2',{exact:true}).fill('Fixture ribbon');
  await page.getByRole('button',{name:'Save changes',exact:true}).click();
  await expect.poll(() => saves.length).toBe(1);
  expect(saves[0].payload).toEqual({contents:[{label:'Fixture rose',quantity:2},{label:'Fixture ribbon',quantity:null}],expectedRevision:3});
});

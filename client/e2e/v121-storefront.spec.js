import { test, expect } from '@playwright/test';
import { mockCatalog, detail, cards } from './catalog-fixtures.js';
import { mockCommerce } from './commerce-fixtures.js';
import { basename } from 'node:path';
import { ownerReviews } from '../src/content/owner-confirmed-reviews.js';
import { initialOccasions } from '../../shared/gifting.mjs';

const poster = '/media/tap-wrap-gift-box-poster.webp';
const catalogOptions = {
  products: cards.map((item, index) => ({ ...item, mainImageUrl: poster, ...(index === 2 ? { businessState:'out_of_stock' } : {}), ...(index === 3 ? { priceApproved:false, pricePiastres:null, orderingAvailable:false } : {}) })),
  occasions:[...initialOccasions, {slug:'christmas',name:'Christmas'}, {slug:'ramadan',name:'Ramadan'}, {slug:'valentines-day',name:'Valentine\u2019s Day'}],
  product: { ...detail, mainImageUrl: poster, galleryUrls: [poster, '/media/tap-wrap-laser-engraving-poster.webp'], contents: [{ label:'Fixture keepsake',quantity:2 }] },
};

async function prepareScreenshot(page) {
  for (const image of await page.locator('.signature-grid img:visible, .occasion-grid img:visible, .catalog-shop .catalog-grid img:visible').all()) {
    await image.scrollIntoViewIfNeeded();
    await expect.poll(() => image.evaluate(node => node.naturalWidth)).toBeGreaterThan(0);
  }
  await page.evaluate(async () => {
    await document.fonts.ready;
    document.activeElement?.blur();
    window.scrollTo({top:0,behavior:'instant'});
  });
}

test('storefront visual evidence against disposable responses', async ({page, browser}, info) => {
  test.setTimeout(120000);
  await page.emulateMedia({reducedMotion:'reduce'});
  await mockCatalog(page, catalogOptions);
  for (const width of [390,1440]) {
    await page.setViewportSize({width,height:900});
    for (const route of ['/', '/shop', '/products/fixture-gift-2', '/customize', '/contact#questions']) {
      await page.goto(route);
      await expect(page.locator('main h1')).toBeVisible();
      if (route === '/' || route === '/shop') await expect(page.locator('.catalog-card').first()).toBeVisible();
      if (route.startsWith('/products/')) {
        await page.getByText("What's inside",{exact:true}).click();
        await page.locator('.product-accordions summary').last().click();
      }
      await prepareScreenshot(page);
      await page.screenshot({path:info.outputPath(`${basename(route).replace('#','-') || 'home'}-${width}.png`),fullPage:true,animations:'disabled'});
      if (route === '/') {
        const footer = page.getByRole('contentinfo');
        await expect(footer.getByRole('navigation',{name:'Customer care'}).getByRole('link')).toHaveCount(4);
        await expect(footer.getByRole('navigation',{name:'Information'}).getByRole('link')).toHaveCount(5);
        await expect(footer).toHaveCSS('grid-template-columns', width === 1440 ? /^\S+ \S+ \S+ \S+$/ : /^\S+ \S+$/);
        await footer.screenshot({path:info.outputPath(`footer-${width}.png`),animations:'disabled'});
        if (width === 1440) {
          await page.locator('.studio-reviews').screenshot({path:info.outputPath('home-rating-and-reviews.png'),animations:'disabled'});
          await page.locator('#occasions').screenshot({path:info.outputPath('home-occasion-strip.png'),animations:'disabled'});
        }
      }
    }
    const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce',baseURL:'http://127.0.0.1:5191'});
    const account=await context.newPage();
    await mockCommerce(account,{role:'customer',checkoutEnabled:true,cart:{items:[{id:'fixture-box',kind:'gift_box_v2',name:'Gift Box',quantity:1,valid:true,lineTotalPiastres:100000,giftBox:{personalization:{photoCount:2,sticker:{text:'Fixture sticker'}},giftCard:{selected:true,message:'Fixture card message'}}}],quantity:1,subtotalPiastres:100000}});
    const headers={'access-control-allow-origin':'http://127.0.0.1:5191','access-control-allow-credentials':'true'};
    await account.route('**/api/v1/commerce/orders?*',route=>route.fulfill({headers,json:{ok:true,data:{orders:[],pagination:{pages:0}}}}));
    await account.goto('/my-orders');
    await expect(account.locator('.commerce-empty')).toBeVisible();
    await account.screenshot({path:info.outputPath(`my-orders-${width}.png`),fullPage:true});
    await account.goto('/checkout');
    await expect(account.locator('.checkout-line-description')).toHaveText('Gift Box \u00d7 1');
    await expect(account.locator('.commerce-summary-item')).toContainText('EGP 1,000.00');
    await expect(account.locator('.checkout-line-thumbnail')).toContainText('Your gift box');
    await expect(account.locator('.commerce-summary')).not.toContainText(/Fixture sticker|Fixture card message|photo prints/i);
    await account.screenshot({path:info.outputPath(`checkout-${width}.png`),fullPage:true});
    await context.close();
  }
});

test('home preserves all nine occasion destinations, all reviews, and the full FAQ target', async ({ page, context }, info) => {
  await page.setViewportSize({width:390,height:850});
  await page.emulateMedia({reducedMotion:'reduce'});
  const metrics = await context.newCDPSession(page);
  await metrics.send('Performance.enable');
  await mockCatalog(page, catalogOptions);
  await page.goto('/');
  await expect(page.locator('.studio-hero small')).toHaveText('Personalized gifts · Order tracking');
  await expect(page.getByRole('navigation',{name:'Shop by budget'})).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'More gifts to discover'})).toHaveCount(0);
  const signature = page.locator('section[aria-labelledby="signature-heading"]');
  const cta = signature.getByRole('link',{name:'Explore the collection'});
  await expect(cta).toHaveAttribute('href','/shop?collection=signature');
  expect((await cta.boundingBox()).y).toBeGreaterThan((await signature.locator('.signature-grid').boundingBox()).y);
  const grid = page.getByRole('region', { name: 'Occasion cards' });
  const carousel = page.locator('.occasion-carousel');
  for (const [width, columns] of [[320, 0], [390, 0], [440, 0], [768, 4], [1024, 5], [1440, 7]]) {
    await page.setViewportSize({ width, height: 850 });
    await expect(grid).toHaveCount(columns ? 1 : 0);
    await expect(carousel).toHaveCount(columns ? 0 : 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (columns) {
      await expect(grid.getByRole('link')).toHaveCount(9);
      expect(await grid.evaluate(element => getComputedStyle(element).gridTemplateColumns.split(' ').length)).toBe(columns);
      expect(await grid.evaluate(element => element.scrollWidth === element.clientWidth)).toBe(true);
      const positions = await grid.getByRole('link').evaluateAll(links => links.map(link => link.getBoundingClientRect().top));
      expect(positions[columns]).toBeGreaterThan(positions[0]);
    } else {
      const active = carousel.locator('[data-active="true"] a');
      await expect(carousel.locator('.occasion-slide')).toHaveCount(9);
      await expect(carousel.getByRole('link')).toHaveCount(1);
      await expect(active).toHaveText(catalogOptions.occasions[0].name);
      await carousel.screenshot({ path: info.outputPath('occasion-carousel-' + width + '.png'), animations: 'disabled' });
      for (const item of catalogOptions.occasions.slice(1)) {
        await carousel.getByRole('button', { name: 'Next occasion' }).click();
        await expect(active).toHaveAttribute('href', '/shop?collection=all&occasion=' + item.slug);
      }
      await carousel.getByRole('button', { name: 'Next occasion' }).click();
      await expect(active).toHaveText(catalogOptions.occasions[0].name);
    }
    if (width === 390 || width === 1440) {
      const cards = await page.getByRole('region', { name: 'Customer testimonials' }).boundingBox();
      const previous = await page.getByRole('button', { name: 'Previous review' }).boundingBox();
      const next = await page.getByRole('button', { name: 'Next review' }).boundingBox();
      if (width === 1440) {
        expect(previous.x + previous.width).toBeLessThan(cards.x);
        expect(next.x).toBeGreaterThan(cards.x + cards.width);
        expect(previous.y).toBeGreaterThan(cards.y);
      } else {
        expect(next.x - previous.x).toBeGreaterThan(cards.width / 2);
        expect(previous.y).toBeGreaterThan(cards.y + cards.height);
      }
      if (columns) await grid.screenshot({ path: info.outputPath('occasion-grid-' + width + '.png'), animations: 'disabled' });
      await page.locator('.review-collection').screenshot({ path: info.outputPath('review-arrows-' + width + '.png'), animations: 'disabled' });
    }
  }
  for (const item of catalogOptions.occasions) {
    await expect(grid.locator('a[href="/shop?collection=all&occasion=' + item.slug + '"]')).toHaveCount(1);
  }
  await expect(page.getByRole('button', { name: 'Next occasion' })).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 850 });
  const row = page.getByRole('region',{name:'Customer testimonials'});
  await expect(row).toHaveCSS('scrollbar-width','none');
  const rendered = await row.locator('figure').evaluateAll(nodes => nodes.map(card => {
    const quote=card.querySelector('blockquote');
    return [card.dataset.reviewId,card.querySelector('bdi').textContent,quote.textContent,quote.lang,quote.dir,card.querySelector('.customer-words-stars').getAttribute('aria-label')];
  }));
  expect(rendered).toEqual(ownerReviews.map(review => [review.id,review.authorLabel,review.text,review.language,review.language === 'ar-EG' ? 'rtl' : 'ltr','5 out of 5 stars']));
  await expect(page.getByText('Business rating 4.9 out of 5',{exact:true})).toHaveCount(1);
  await expect(page.getByText('10,000+ happy customers',{exact:true})).toBeVisible();
  const counter = page.locator('.review-controls output');
  await expect(counter).toHaveCSS('clip-path','inset(50%)');
  await expect(counter).toHaveText('Review 1 of 64');
  await page.getByRole('button',{name:'Next review'}).click();
  await expect(counter).toHaveText('Review 2 of 64');
  await page.getByRole('button',{name:'Previous review'}).click();
  await expect(counter).toHaveText('Review 1 of 64');
  await row.focus();
  await page.keyboard.press('End');
  await expect(counter).toHaveText(/64 of 64/);
  await expect(row.locator('figure').last()).toBeInViewport();
  await page.keyboard.press('Home');
  await expect(counter).toHaveText('Review 1 of 64');
  await row.scrollIntoViewIfNeeded();
  const {x,y,width,height}=await row.boundingBox();
  const point={x:Math.round(x+width*.8),y:Math.round(y+Math.min(85,height/2))};
  await metrics.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
  for (let distance=70;distance<=245;distance+=35) {
    await metrics.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:point.x-distance,y:point.y}]});
  }
  await metrics.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await expect(counter).not.toHaveText('Review 1 of 64');
  await page.setViewportSize({width:1440,height:850});
  await expect.poll(() => row.evaluate(element => element.clientWidth)).toBeGreaterThan(900);
  await row.press('End');
  await expect.poll(() => row.evaluate(element => element.scrollWidth - element.scrollLeft - element.clientWidth)).toBeLessThan(2);
  await expect(page.getByRole('button',{name:'Next review'})).toBeDisabled();
  await expect(counter).toHaveText(/Reviews \d+–64 of 64/);
  const { metrics: timings } = await metrics.send('Performance.getMetrics');
  await info.attach('home-render-measurement',{contentType:'application/json',body:JSON.stringify({
    viewport:390, reviews:rendered.length,
    metrics:timings.filter(item=>['Nodes','LayoutCount','LayoutDuration','RecalcStyleDuration','ScriptDuration','TaskDuration'].includes(item.name)),
  })});
  await expect(page.getByRole('link',{name:'Read all reviews'})).toHaveAttribute('href','/reviews');
  const faq = page.getByRole('link',{name:'View all FAQs'});
  await expect(faq).toHaveAttribute('href','/contact#questions');
  await faq.click();
  await expect(page).toHaveURL(/\/contact#questions$/);
  async function anchorVisible() {
    await expect.poll(() => page.locator('#questions').evaluate(section => {
      const top = section.getBoundingClientRect().top;
      return top >= document.querySelector('.site-header').getBoundingClientRect().bottom && top < innerHeight * .65;
    })).toBe(true);
  }
  await anchorVisible();
  await page.reload();
  await anchorVisible();
});

test('home and customization use identical service cards and keyboard destinations',async ({page})=>{
  await mockCatalog(page,catalogOptions);
  for(const width of [320,390,440,768,1024,1440]){
    await page.setViewportSize({width,height:850});
    const results=[];
    for (const path of ['/','/customize']) {
      await page.goto(path);
      const services=page.locator('.studio-services');
      await expect(services.locator('article')).toHaveCount(2);
      await page.evaluate(() => document.fonts.ready);
      results.push(await services.locator('article').evaluateAll(cards=>cards.map(card=>({
        content:card.querySelector('a').textContent,
        path:card.querySelector('a').getAttribute('href'),
        poster:card.querySelector('video')?.getAttribute('poster') || card.querySelector('img')?.getAttribute('src'),
        width:Math.round(card.getBoundingClientRect().width),
        height:Math.round(card.getBoundingClientRect().height),
        links:card.querySelectorAll('a,button,[tabindex]').length,
      }))));
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    }
    expect(results[0]).toEqual(results[1]);
    expect(results[1].map(item=>[item.path,item.links])).toEqual([['/customize/gift-box',1],['/customize/laser-engraving',1]]);
  }
});

for(const role of [null,'customer','admin']) test(`drawer order and verified ${role || 'guest'} action`,async ({page})=>{
  await page.setViewportSize({width:390,height:850});
  await mockCatalog(page,{role});
  await page.goto('/');
  const opener=page.getByRole('button',{name:'Open menu'});
  await opener.click();
  const dialog=page.getByRole('dialog',{name:'Main menu'});
  expect(await dialog.locator('.drawer-nav > ul a').allTextContents()).toEqual(['Signature Boxes','Occasions','Build a Box','Engraving','Shop All','Personalized Gifts','Track Order']);
  await expect(dialog.getByRole('link',{name:role==='admin'?'Dashboard':role?'My Orders':'Sign In'})).toHaveAttribute('href',role==='admin'?'/admin':role?'/my-orders':'/login');
  await page.keyboard.press('Escape');
  await expect(opener).toBeFocused();
  await page.setViewportSize({width:1024,height:850});
  expect(await page.locator('.desktop-navigation').evaluate(nav => nav.getBoundingClientRect().right <= document.querySelector('.header-actions').getBoundingClientRect().left + 1)).toBe(true);
});

test('resolved shop controls toggle collection and occasion while retaining history and scope',async ({page})=>{
  const fixture=await mockCatalog(page,catalogOptions);
  await page.goto('/shop');
  const collections=page.getByRole('navigation',{name:'Gift collections'});
  const signature=collections.getByRole('link',{name:'Signature Boxes'});
  await expect(signature).toHaveAttribute('aria-current','page');
  for (const width of [320, 390, 440, 768, 1024, 1440]) {
    await page.setViewportSize({width,height:850});
    const heading = await page.getByRole('heading',{level:1}).boundingBox();
    const choices = await collections.boundingBox();
    const search = await page.getByRole('search').boundingBox();
    expect(choices.y).toBeGreaterThan(heading.y);
    expect(search.y).toBeGreaterThan(choices.y);
    expect(Math.abs(search.width - choices.width)).toBeLessThan(2);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }
  await signature.click();
  await expect(page).toHaveURL('/shop?collection=all');
  await expect(collections.locator('[aria-current]')).toHaveCount(0);
  await expect(page.getByRole('heading',{level:1})).toHaveText('Shop all gifts');
  const birthday=page.getByRole('navigation',{name:'Filter by occasion'}).getByRole('link',{name:'Birthday'});
  await birthday.click();
  await expect(page).toHaveURL(/collection=all&occasion=birthday/);
  await birthday.click();
  await expect(page).toHaveURL('/shop?collection=all');
  await page.goBack();
  await expect(birthday).toHaveAttribute('aria-current','true');
  await page.goto('/shop?q=Fixture&sort=price_asc&minPrice=1000&page=2');
  await expect(collections.locator('[aria-current]')).toHaveCount(0);
  await collections.getByRole('link',{name:'Other Gifts'}).click();
  const url=new URL(page.url());
  expect(Object.fromEntries(url.searchParams)).toEqual({q:'Fixture',sort:'price_asc',minPrice:'1000',collection:'other'});
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content',/noindex/);
  await page.goto('/categories/fixture-gifts/fixture-keepsakes?collection=signature');
  await signature.click();
  await expect(page).toHaveURL(/\/categories\/fixture-gifts\/fixture-keepsakes\?collection=all$/);
  await expect.poll(()=>fixture.requests.some(({path,params})=>path==='/public/products' && params.category==='fixture-gifts' && params.subcategory==='fixture-keepsakes')).toBe(true);
});

test('product pages keep canonical actions, accurate contents and configured delivery',async({page})=>{
  await mockCatalog(page,catalogOptions);
  const headers={'access-control-allow-origin':'http://127.0.0.1:5191','access-control-allow-credentials':'true'};
  let fixed=false, missingContents=false;
  await page.route('**/api/v1/commerce/shipping',route=>route.fulfill({headers,json:{ok:true,data:{
    rates:{cairoGizaPiastres:fixed?9000:null,otherGovernoratesPiastres:fixed?12000:null},deliveryOptions:{sameDay:!fixed,tomorrow:true,scheduled:true},
  }}}));
  await page.route('**/api/v1/public/products/fixture-gift-2',route=>route.fulfill({headers,json:{ok:true,data:{
    product:{...catalogOptions.product,contents:missingContents?[]:[{label:'Fixture keepsake',quantity:2},{label:'Fixture ribbon',quantity:null}]},
  }}}));
  await page.goto('/shop');
  const grid=page.locator('.catalog-grid');
  await expect(grid.locator('.catalog-card')).not.toHaveCount(0);
  expect(await grid.locator('.catalog-card-action').evaluateAll(nodes=>nodes.slice(0,4).map(node=>node.textContent))).toEqual(['Add to Cart','Choose Options','View Details','View Details']);
  await expect(grid.getByRole('link',{name:/WhatsApp/})).toHaveCount(0);
  await grid.getByRole('link',{name:'Choose Options: Fixture Gift 02'}).click();
  const accordion=page.locator('.product-accordions');
  await expect(accordion.locator('summary')).toHaveText(['Description',"What's inside",'Delivery']);
  await accordion.getByText("What's inside",{exact:true}).click();
  await expect(accordion.getByText('Fixture keepsake',{exact:true})).toBeVisible();
  await expect(accordion.locator('.product-content-quantity')).toHaveText('× 2');
  await expect(accordion.locator('.product-contents-list li').last()).toHaveText('Fixture ribbon');
  await accordion.getByText('Delivery',{exact:true}).click();
  await expect(accordion.getByText('Same-day delivery for eligible orders')).toBeVisible();
  await expect(accordion.getByText(/confirm the delivery fee with you on WhatsApp/)).toBeVisible();
  const enquiry=page.locator('.product-purchase-section').getByRole('link',{name:'Ask on WhatsApp'});
  await expect(enquiry.locator('svg')).toHaveAttribute('aria-hidden','true');
  await expect(enquiry).toHaveAttribute('rel','noopener noreferrer');
  fixed=true; missingContents=true;
  await page.reload();
  await accordion.getByText("What's inside",{exact:true}).click();
  await expect(accordion.getByText(/contents haven't been listed yet/)).toBeVisible();
  await accordion.getByText('Delivery',{exact:true}).click();
  await expect(accordion.getByText(/confirm the delivery fee with you on WhatsApp/)).toBeVisible();
  await expect(accordion.getByText('Same-day delivery for eligible orders')).toHaveCount(0);
});

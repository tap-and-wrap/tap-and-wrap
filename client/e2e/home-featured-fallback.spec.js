import { test, expect } from '@playwright/test';
import { mockCatalog,detail,cards as fixtureCards } from './catalog-fixtures.js';

for (const count of [0,2,4,12]) {
  test('homepage uses bounded signature results with '+count+' orderable choices',async ({page}) => {
    const products=fixtureCards.map((item,i) => ({...item,commercialCollection:i<18?'signature':'other',orderingAvailable:i<count}));
    const fixture=await mockCatalog(page,{products});await page.goto('/');
    const cards=page.locator('.signature-grid .catalog-card');
    await expect(cards).toHaveCount(4);
    const names=await cards.locator('h3').allTextContents();
    expect(names).toEqual(products.slice(0,4).map(p=>p.name));
    const requests=fixture.requests.filter(r=>r.path==='/public/products');
    expect(requests.every(r=>r.params.collection==='signature' && Number(r.params.limit)<=8)).toBe(true);
    expect(requests).toHaveLength(count<4?2:1);
  });
}
for(const width of [320,390,1440]) test(`cohesive product cards across homepage, shop and related gifts at ${width}px`,async({page},info)=>{
  await page.setViewportSize({width,height:1000});await mockCatalog(page,{bestSellerCount:6});
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  for(const [path,selector,label] of [['/','.signature-grid','home'],['/shop','.catalog-results .catalog-grid','shop'],[`/products/${detail.slug}`,'.product-related .catalog-grid','related']]) {
    await page.goto(path);await expect(page.getByTestId('ribbon-opening')).toHaveCount(0);const grid=page.locator(selector);await expect(grid.locator('.catalog-card').first()).toBeVisible();
    const card=grid.locator('.catalog-card').first();await expect(card).toHaveCSS('border-radius','14px');await expect(card).toHaveCSS('border-top-width','1px');
    if(label==='home') expect(await grid.evaluate(node=>getComputedStyle(node).gridTemplateColumns.split(' ').length)).toBe(width===1440 ? 4 : 2);
    const bottoms=await grid.locator('.catalog-card').evaluateAll(nodes=>nodes.slice(0,2).map(node=>node.querySelector('.catalog-card-action').getBoundingClientRect().bottom));expect(Math.abs(bottoms[0]-bottoms[1])).toBeLessThan(2);
    const actionFonts=await grid.locator('.catalog-card-action').evaluateAll(nodes=>nodes.slice(0,2).map(node=>getComputedStyle(node).fontSize));expect(actionFonts[0]).toBe(actionFonts[1]);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await grid.screenshot({path:info.outputPath(`cards-${label}-${width}.png`)});
  }
  expect(errors).toEqual([]);
});

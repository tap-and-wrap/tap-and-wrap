import { test, expect } from '@playwright/test';
import { cartWithProduct, commerceProduct, mockCommerce } from './commerce-fixtures.js';
import { chooseOption } from './select-option.js';

test('merchant can save delivery scheduling without fixed-rate controls', async ({ page }, info) => {
  const fixture=await mockCommerce(page, { role:'admin' });
  await page.goto('/admin/shipping');
  await expect(page.getByRole('heading',{name:'Delivery settings'})).toBeVisible();
  const save=page.getByRole('button',{name:'Save delivery settings'});
  await expect(page.getByRole('checkbox',{name:/Activate these rates/})).toHaveCount(0);
  await page.getByRole('checkbox',{name:'Use configured scheduling rules'}).check();
  await page.getByRole('checkbox',{name:'Tomorrow',exact:true}).check();
  await page.getByRole('checkbox',{name:'Cairo',exact:true}).check();
  await save.click();
  await expect(page.getByText(/Delivery settings saved/)).toBeVisible();
  const writes=fixture.calls.filter(call=>call.path==='/admin/commerce/shipping'&&call.method==='PATCH');
  expect(writes).toHaveLength(1);
  expect(writes[0].body).toMatchObject({expectedRevision:1,deliveryRules:{tomorrow:true,destinations:['cairo']}});
  expect(fixture.state.shipping.revision).toBe(2);
  expect(fixture.state.order.totals.totalPiastres).toBe(34000);
  await page.setViewportSize({width:390,height:800});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:info.outputPath('admin-delivery-390.png'),fullPage:true});
});

test('checkout refreshes for governorate while delivery fees remain pending',async({page})=>{
  const fixture=await mockCommerce(page,{checkoutEnabled:true,cart:cartWithProduct(commerceProduct),shipping:{approved:true,cairoGizaPiastres:9000,otherGovernoratesPiastres:12000}});
  await page.goto('/checkout');
  await chooseOption(page.getByRole('combobox',{name:/^Governorate/}),'cairo');
  await expect(page.locator('.commerce-summary .commerce-total')).toContainText('250.00');
  await expect(page.locator('.commerce-summary')).toContainText('Confirmed later');
  await chooseOption(page.getByRole('combobox',{name:/^Governorate/}),'alexandria');
  await expect.poll(()=>fixture.calls.some(call=>call.path==='/commerce/checkout/quote' && call.body.governorate==='alexandria')).toBe(true);
  await expect(page.locator('.commerce-summary .commerce-total')).toContainText('250.00');
  const quoted=fixture.calls.filter(call=>call.path==='/commerce/checkout/quote');
  expect(quoted.some(call=>call.body.governorate==='cairo')).toBe(true);
  expect(quoted.some(call=>call.body.governorate==='alexandria')).toBe(true);
});

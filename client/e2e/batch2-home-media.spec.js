import { test, expect } from '@playwright/test';
import { mockCatalog } from './catalog-fixtures.js';

const categoryNames = ['Accessories', 'Food & Treats', 'Gifts & Occasions', 'Home & Kitchen', 'Beauty & Selfcare', 'Baby & Kids', 'Home & Decor', 'Flowers & Plants', 'Outdoor & Travel', 'Electronics & Gaming', 'Office & Stationery', 'Pets'];
const categories = categoryNames.map((name, index) => ({
  _id: String(500 + index).padStart(24, '0'), name,
  slug: name.toLowerCase().replace(/&/g, ' ').replace(/\band\b/g, ' ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
  parentId: null, active: true, featured: false, imageUrl: null, productCount: 3,
}));
const headers = { 'access-control-allow-origin': 'http://127.0.0.1:5191', 'access-control-allow-credentials': 'true' };

test('twelve active main categories retain their original navigation URLs', async ({ page }) => {
  test.setTimeout(60000);
  await mockCatalog(page);
  await page.route('**/api/v1/public/categories?*', route => route.fulfill({ headers, json: { ok: true, data: { categories, pagination: { page: 1, limit: 20, total: 12, pages: 1 } } } }));
  await page.route('**/api/v1/public/categories/*', route => {
    const slug = new URL(route.request().url()).pathname.split('/').at(-1);
    const category = categories.find(item => item.slug === slug);
    return route.fulfill({ headers, status:category?200:404, json:category?{ok:true,data:{category}}:{ok:false,error:{message:'Category not found'}} });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await expect(page.getByRole('navigation',{name:'Gift departments'})).toHaveCount(0);
  await page.goto('/shop?collection=all');
  const filters = page.getByRole('complementary',{name:'Product filters'});
  await filters.getByText('Category',{exact:true}).first().click();
  await expect(filters.getByRole('combobox',{name:'Category'}).locator('option')).toHaveText(['All categories',...categoryNames]);
  for (const item of categories) {
    const path = '/categories/' + item.slug;
    await page.goto(path);
    await expect(page.getByRole('heading',{level:1,name:`${item.name} Gifts`})).toBeVisible();
    await expect(page).toHaveURL(path);
  }
});

test('unverified live feedback cannot replace the owner-confirmed review collection', async ({ page }) => {
  await mockCatalog(page);
  await page.route('**/api/v1/public/site-content', route => route.fulfill({ headers, json: { ok: true, data: {
    about: null, contact: null, policies: {}, faq: [],
    featuredReviews: [{ id: 'isolated-text-only', authorLabel: null, rating: null, text: 'Isolated permission-confirmed customer feedback.' }],
  } } }));
  await page.goto('/');
  const testimonials = page.locator('.studio-quotes');
  await expect(testimonials.locator('figure')).toHaveCount(64);
  await expect(testimonials).toContainText('Yasmin Khaled');
  await expect(testimonials).not.toContainText('Isolated permission-confirmed customer feedback.');
  await expect(page.getByRole('heading', { name: 'What our customers say' })).toBeVisible();
});

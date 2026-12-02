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
  await mockCatalog(page);
  await page.route('**/api/v1/public/categories?*', route => route.fulfill({ headers, json: { ok: true, data: { categories, pagination: { page: 1, limit: 20, total: 12, pages: 1 } } } }));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const links=page.getByRole('navigation',{name:'Gift departments'});
  await expect(links.getByRole('link')).toHaveCount(12);
  for(const item of categories) await expect(links.getByRole('link',{name:item.name,exact:true})).toHaveAttribute('href','/categories/'+item.slug);
  await links.getByRole('link',{name:'Accessories',exact:true}).click();
  await expect(page).toHaveURL(/\/categories\/accessories$/);
});

test('unverified live feedback cannot replace the owner-confirmed review collection', async ({ page }) => {
  await mockCatalog(page);
  await page.route('**/api/v1/public/site-content', route => route.fulfill({ headers, json: { ok: true, data: {
    about: null, contact: null, policies: {}, faq: [],
    featuredReviews: [{ id: 'isolated-text-only', authorLabel: null, rating: null, text: 'Isolated permission-confirmed customer feedback.' }],
  } } }));
  await page.goto('/');
  const testimonials = page.locator('.studio-quotes');
  await expect(testimonials.locator('figure')).toHaveCount(12);
  await expect(testimonials).toContainText('Yasmin Khaled');
  await expect(testimonials).not.toContainText('Isolated permission-confirmed customer feedback.');
  await expect(page.getByRole('heading', { name: 'What our customers say' })).toBeVisible();
});

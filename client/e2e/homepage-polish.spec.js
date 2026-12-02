import { test, expect } from '@playwright/test';
import { mockCatalog } from './catalog-fixtures.js';

for (const width of [320, 1440]) {
  test(`information bar, hero and drawer use the current gifting layout at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await mockCatalog(page);
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: "Gifts they'll remember, wrapped by hand." })).toBeVisible();
    await expect(page.getByTestId('brand-icon-marquee')).toHaveCount(0);
    await expect(page.locator('.announcement')).toHaveText('Pay with InstaPay or cash on delivery');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (width < 1024) {
      await page.getByRole('button', { name: 'Open menu' }).click();
      const drawer = page.getByRole('dialog', { name: 'Main menu' });
      await expect(drawer).toBeVisible();
      await expect(drawer.locator('.drawer-account')).toHaveCount(1);
      await expect(drawer.getByRole('link',{name:'Sign In',exact:true})).toHaveAttribute('href',/^\/login/);
      await expect(drawer.getByRole('link',{name:/Dashboard|My Account/})).toHaveCount(0);
      await expect(drawer.getByRole('link', { name: 'Account' })).toHaveCount(0);
      await expect(drawer.getByRole('button', { name: 'Sign out' })).toHaveCount(0);
      await expect(page.getByRole('link', { name: /^Shopping bag|^Cart/ }).first()).toBeVisible();
    }
  });
}

test('the information bar remains static with reduced motion', async ({ page }) => {
  await mockCatalog(page); await page.emulateMedia({reducedMotion:'reduce'}); await page.goto('/');
  await expect(page.locator('.announcement')).toHaveCSS('animation-name','none');
});

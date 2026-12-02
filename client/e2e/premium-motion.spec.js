import { test, expect } from '@playwright/test';
import { mockCatalog } from './catalog-fixtures.js';

for (const width of [320,1440]) test('gift links and photography remain available with reduced motion at '+width+'px', async ({page}) => {
  await mockCatalog(page);
  await page.setViewportSize({width,height:900});await page.emulateMedia({reducedMotion:'reduce'});await page.goto('/');
  await expect(page.locator('.signature-grid article')).toHaveCount(4);
  await expect(page.locator('.studio-hero-picture img')).toBeVisible();
  const grid=page.locator(width<=700?'.occasion-carousel':'.occasion-grid');
  await expect(grid).toBeVisible();
  if(width<=700) await expect(grid.locator('.occasion-slide').first()).toHaveCSS('transition-duration','0s');
  const link=grid.getByRole('link').first();await link.focus();await expect(link).toBeFocused();
  await page.keyboard.press('Enter');await expect(page).toHaveURL(/occasion=birthday/);
});

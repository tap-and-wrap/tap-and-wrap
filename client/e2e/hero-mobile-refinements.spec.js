import { test, expect } from '@playwright/test';
import { mockCatalog } from './catalog-fixtures.js';

test('split hero keeps photography and heading inside each viewport', async ({page}) => {
  await mockCatalog(page);await page.goto('/');
  for (const width of [320,375,440,1440]) {
    await page.setViewportSize({width,height:900});
    const image=await page.locator('.studio-hero-picture').boundingBox();
    const heading=await page.locator('#home-hero-heading').boundingBox();
    expect(image.x).toBeGreaterThanOrEqual(0);
    expect(image.x+image.width).toBeLessThanOrEqual(width);
    expect(width<=700 ? image.y < heading.y : heading.x < image.x).toBe(true);
  }
});

test('skip link stays hidden until keyboard focus and retains focus across viewport changes', async ({ page }) => {
  await mockCatalog(page); await page.goto('/');
  const skip = page.getByRole('link', { name: 'Skip to main content', exact: true });
  const onScreen = () => skip.evaluate(node => node.getBoundingClientRect().bottom > 0);
  for (const width of [320, 1440, 375]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await onScreen()).toBe(false);
  }
  await page.keyboard.press('Tab');
  await expect(skip).toBeFocused(); expect(await onScreen()).toBe(true);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(skip).toBeFocused(); expect(await onScreen()).toBe(true);
  await page.keyboard.press('Enter');
  await expect(page.locator('#main-content')).toBeFocused(); expect(await onScreen()).toBe(false);
});

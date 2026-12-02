import { test, expect } from '@playwright/test';
import { mockCatalog } from './catalog-fixtures.js';
import { approvedFaqFallback } from '../src/content/final-faq.js';

test('all twelve confirmed testimonials remain readable with reduced motion',async ({page}) => {
  await mockCatalog(page);await page.emulateMedia({reducedMotion:'reduce'});await page.goto('/');
  const quotes=page.locator('.studio-quotes');
  await expect(quotes.locator('figure')).toHaveCount(12);
  await expect(quotes.locator('[aria-label="5 out of 5 stars"]')).toHaveCount(12);
  await quotes.focus();await expect(quotes).toBeFocused();
  await expect(quotes).toHaveCSS('animation-name','none');
});

test('FAQ categories show four approved answers each on the homepage', async ({ page }) => {
  await mockCatalog(page); await page.goto('/');
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 900 });
    const positions = await page.locator('.home-faq-categories button').evaluateAll(buttons => buttons.map(button => button.getBoundingClientRect().top));
    expect(Math.max(...positions) - Math.min(...positions)).toBeLessThan(1);
  }
  for (const [label, count] of [['Orders', 4], ['Shipping', 4], ['Personalization', 4]]) {
    await page.getByRole('button', { name: label, exact: true }).click();
    const questions = page.locator('.home-faq-card');
    await expect(questions).toHaveCount(count);
    for (const question of await questions.all()) {
      const button = question.getByRole('button');
      const text = await button.innerText();
      const original = approvedFaqFallback.find(entry => text.startsWith(entry.question));
      expect(original).toBeTruthy();
      await button.click();
      await expect(button).toHaveAttribute('aria-expanded', 'true');
      await expect(question.locator('p')).toHaveText(original.answer);
      await button.click();
      await expect(question.locator('p')).toBeHidden();
    }
  }
});

test('mobile occasion indicators wrap and expose the selected slide',async ({page}) => {
  await mockCatalog(page);await page.setViewportSize({width:320,height:900});await page.goto('/');
  const dots=page.locator('.occasion-indicators button');
  await expect(dots).toHaveCount(6);
  await page.getByRole('button',{name:'Previous occasion'}).click();await expect(dots.last()).toHaveAttribute('aria-current','true');
  await page.getByRole('button',{name:'Next occasion'}).click();await expect(dots.first()).toHaveAttribute('aria-current','true');
  expect(await page.evaluate(() => document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

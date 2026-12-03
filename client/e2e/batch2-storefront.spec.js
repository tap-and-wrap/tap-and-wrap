import { test, expect } from '@playwright/test';
import { mockCatalog } from './catalog-fixtures.js';
import { publicContacts } from '../../shared/storefront-content.mjs';

const browserErrors = new WeakMap();
test.beforeEach(({ page }) => { const errors = []; browserErrors.set(page, errors); page.on('pageerror', error => errors.push(error.message)); });
test.afterEach(({ page }) => { expect(browserErrors.get(page), 'No uncaught storefront exceptions').toEqual([]); });

const headers = { 'access-control-allow-origin': 'http://127.0.0.1:5191', 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'content-type,x-csrf-token,x-tracking-consent', 'access-control-allow-methods': 'GET,POST,OPTIONS' };
const contact = { email: 'approved-fixture@example.test', whatsapp: '01012345678', instagram: 'https://www.instagram.com/approved_fixture' };
const claims = [
  { id: 'customers', value: 50000, scale: 1000, suffix: 'K+', label: 'Customers' },
  { id: 'returning', value: 90, scale: 1, suffix: '%+', label: 'Returning Customers' },
  { id: 'reviews', value: 10000, scale: 1000, suffix: 'K+', label: 'Reviews' },
  { id: 'years', value: 9, scale: 1, suffix: '+', label: 'Years in the Market' },
].map(item => ({ ...item, approved: true, source: 'Isolated fixture evidence, not a merchant claim', approvalEvidence: 'Synthetic test approval', approvedAt: '2026-10-09T09:00:00.000Z' }));

async function developerFixture(page, content) {
  await page.route('**/src/content/developer-content.js*', route => route.fulfill({ contentType: 'application/javascript', body: `export const developerContent = ${JSON.stringify(content)};` }));
}
async function navigationFixture(page, initialRole) {
  const catalog = await mockCatalog(page);
  let role = initialRole;
  const calls = [];
  await page.route('**/api/v1/auth/me', route => route.fulfill({ headers, json: { ok: true, data: { user: role ? { id: `synthetic-${role}`, name: 'Isolated navigation user', role } : null } } }));
  await page.route('**/api/v1/admin/ping', route => route.fulfill({ status: role === 'admin' ? 200 : 403, headers, json: role === 'admin' ? {ok:true,data:{admin:true}} : {ok:false,error:{message:'Admin required'}} }));
  await page.route('**/api/v1/auth/logout', route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    calls.push(route.request().headers()); role = null;
    return route.fulfill({ headers, json: { ok: true, data: { signedOut: true } } });
  });
  return { catalog, calls, switchRole(next) { role = next; } };
}

test('owner storefront header keeps the logo centered and all actions separate at every release viewport',async({page},info)=>{
  await navigationFixture(page,'admin');await page.goto('/');
  for(const width of [320,390,440,768,1024,1440]){
    await page.setViewportSize({width,height:900});const logo=await page.locator('.site-logo').boundingBox(),actions=await page.locator('.header-actions').boundingBox();
    expect(logo.x+logo.width).toBeLessThanOrEqual(actions.x);
    if(width<1024){const opener=await page.getByRole('button',{name:'Open menu',exact:true}).boundingBox();expect(opener.x+opener.width).toBeLessThanOrEqual(logo.x);}
    await page.locator('.site-logo img').evaluate(n=>n.decode());await page.screenshot({path:info.outputPath(width+'-owner-header.png'),animations:'disabled'});
  }
});

for (const width of [320, 375, 390, 440, 768, 1024, 1440, 1920]) {
  test(`storefront stays contained with original logo and sticky navigation at ${width}px`, async ({ page }) => {
    await mockCatalog(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    await expect(page.locator('header a.header-account')).toHaveAttribute('href', '/login');
    const logo = page.locator('header .site-logo img');
    await expect(logo).toHaveAttribute('width', '2000');
    await expect(logo).toHaveAttribute('height', '667');
    const box = await logo.boundingBox();
    expect(Math.abs(box.width / box.height - 2000 / 667)).toBeLessThan(.01);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (width >= 1024) {
      await expect(page.locator('.desktop-navigation')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Open menu', exact: true })).toHaveCount(0);
      expect(box.x).toBeLessThan(width / 4);
      const nav = await page.locator('.desktop-navigation').boundingBox();
      const actions = await page.locator('.header-actions').boundingBox();
      expect(box.x + box.width).toBeLessThan(nav.x);
      expect(nav.x + nav.width).toBeLessThan(actions.x);
    } else {
      await expect(page.getByRole('button', { name: 'Open menu', exact: true })).toBeVisible();
      await expect(page.locator('.desktop-navigation')).toBeHidden();
      await page.getByRole('button', { name: 'Open menu', exact: true }).click();
      const drawer = page.getByRole('dialog', { name: 'Main menu' });
      await expect(drawer).toBeVisible();
      expect(await drawer.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
      await page.keyboard.press('Escape'); await expect(drawer).toHaveCount(0);
    }
    await page.evaluate(() => window.scrollTo(0, 700));
    await expect.poll(() => page.locator('.site-header-stack').evaluate(element => Math.round(element.getBoundingClientRect().top))).toBe(0);
    expect(await page.locator('.announcement').evaluate(element => Math.round(element.getBoundingClientRect().top))).toBe(0);
    expect(await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--site-header-height')))).toBeCloseTo((await page.locator('.site-header-stack').boundingBox()).height, 0);
    if (width === 320 || width === 1440) {
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect.poll(() => page.locator('.site-header-stack').evaluate(element => Math.round(element.getBoundingClientRect().top))).toBe(0);
      await page.screenshot({ path: `test-results/batch2-home-${width}.png`, fullPage: true });
    }
  });
}

for (const role of [null, 'customer', 'admin']) {
  for (const width of [390, 1440]) {
    test(`navigation follows verified ${role || 'guest'} role at ${width}px`, async ({ page }) => {
      await navigationFixture(page, role);
      await page.setViewportSize({ width, height: 900 }); await page.goto('/shop');
      await expect(page.locator('header a.header-account')).toHaveAttribute('href', role === 'admin' ? '/admin' : role === 'customer' ? '/my-orders' : '/login');
      if (width < 1024) await page.getByRole('button', { name: 'Open menu', exact: true }).click();
      const nav = page.getByRole('navigation', { name: 'Main navigation', exact: true });
      await expect(nav.getByRole('link', { name: 'Track Order', exact: true })).toHaveCount(width < 1024 || !role ? 1 : 0);
      await expect(nav.getByRole('link', { name: 'My Orders', exact: true })).toHaveCount(role === 'customer' ? 1 : 0);
      await expect(nav.getByRole('link', { name: 'Dashboard', exact: true })).toHaveCount(width<1024 && role==='admin' ? 1 : 0);
      await expect(nav.getByRole('link', { name: 'Contact', exact: true })).toHaveCount(0);
      if (width < 1024) {
        const drawer = page.getByRole('dialog', { name: 'Main menu' });
        await expect(drawer).toBeVisible();
        await expect(drawer.getByRole('link', { name: 'Account', exact: true })).toHaveCount(0);
        await expect(drawer.getByRole('button', { name: 'Sign out', exact: true })).toHaveCount(0);
        await page.keyboard.press('Escape');
        await expect(drawer).toHaveCount(0);
        await expect(page.locator('header a.header-account')).toHaveAttribute('href', role === 'admin' ? '/admin' : role === 'customer' ? '/my-orders' : '/login');
        if (role === 'admin') {
          await expect(page.locator('header .header-signout')).toBeHidden();
        } else {
          await expect(page.locator('header').getByRole('button', { name: 'Sign out', exact: true })).toHaveCount(0);
          await page.getByRole('button',{name:'Open menu',exact:true}).click();
          await page.getByRole('dialog',{name:'Main menu'}).getByRole('link',{name:role==='customer'?'My Orders':'Sign In',exact:true}).click();
          await expect(page).toHaveURL(role === 'customer' ? /\/my-orders$/ : /\/login$/);
        }
      }
    });
  }
}

test('unknown sessions expose no role destinations, then account switching updates both menus and admin sign-out', async ({ page }) => {
  const fixture = await navigationFixture(page, 'admin');
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  await page.route('**/api/v1/auth/me', async route => { await pending; return route.fallback(); });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Checking account', exact: true })).toBeDisabled();
  await expect(page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: /Track Order|My Orders|Dashboard/ })).toHaveCount(0);
  release();
  await expect(page.locator('header a.header-account')).toHaveAttribute('href', '/admin');
  fixture.switchRole('customer');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('header a.header-account')).toHaveAttribute('href', '/my-orders');
  await expect(page.locator('.desktop-navigation')).toContainText('My Orders');
  fixture.switchRole('admin');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('.desktop-navigation')).not.toContainText('Dashboard');
  await expect(page.locator('header a.header-account')).toHaveAttribute('href','/admin');
  await page.goto('/admin');
  await page.getByText('Account settings',{exact:true}).click();
  await page.getByRole('button',{name:'Sign out',exact:true}).click();
  await page.getByRole('dialog',{name:'Sign out of Tap & Wrap?'}).getByRole('button',{name:'Sign out',exact:true}).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.locator('header a.header-account')).toHaveAttribute('href', '/login');
  await expect(page.locator('.desktop-navigation')).toContainText('Track Order');
  expect(fixture.calls).toHaveLength(1); expect(fixture.calls[0]['x-csrf-token']).toBe('isolated-fixture-token');
});

test('mobile navigation supports keyboard containment, padding, backdrop, Escape and opener restoration', async ({ page }) => {
  await navigationFixture(page, 'customer');
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto('/shop');
  const trigger = page.getByRole('button', { name: 'Open menu', exact: true });
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'Main menu' });
  await expect(dialog).toBeVisible();
  expect(await page.evaluate(() => document.body.style.overflow)).toBe('hidden');
  for (let index = 0; index < 12; index++) await page.keyboard.press('Tab');
  expect(await dialog.evaluate(element => element.contains(document.activeElement))).toBe(true);
  for (let index = 0; index < 12; index++) await page.keyboard.press('Shift+Tab');
  expect(await dialog.evaluate(element => element.contains(document.activeElement))).toBe(true);
  await dialog.click({ position: { x: 24, y: 8 } }); await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0); await expect(trigger).toBeFocused();
  expect(await page.evaluate(() => document.body.style.overflow)).not.toBe('hidden');
  // Phones use the approved fullscreen panel. A tablet leaves a genuine
  // backdrop to the RIGHT of the left-hand drawer, clear of scrollbar gutters.
  await page.setViewportSize({ width: 768, height: 844 });
  await trigger.click();
  await dialog.evaluate(element => Promise.all(element.getAnimations().map(animation => animation.finished)));
  const bounds = await dialog.boundingBox();
  const documentRight = await page.evaluate(() => document.documentElement.getBoundingClientRect().right - 16);
  expect(documentRight-bounds.x-bounds.width, 'A clickable tablet backdrop remains clear of scrollbar gutters').toBeGreaterThan(0);
  const backdropX = (bounds.x+bounds.width+documentRight) / 2;
  expect(backdropX).toBeGreaterThan(bounds.x+bounds.width);
  await page.mouse.click(backdropX, 400); await expect(dialog).toHaveCount(0); await expect(trigger).toBeFocused();
  await trigger.click(); await dialog.getByRole('link', { name: 'Personalized Gifts' }).click();
  await expect(page).toHaveURL(/\/customize$/); await expect(dialog).toHaveCount(0);
  await trigger.click(); await page.setViewportSize({ width: 1440, height: 900 }); await expect(dialog).toHaveCount(0);
});

test('the information bar and search remain accessible beside the verified account', async ({page}) => {
  await mockCatalog(page,{role:'admin'});await page.goto('/');
  await expect(page.locator('.announcement')).toHaveText('Pay with InstaPay or cash on delivery');
  await expect(page.locator('header a.header-account')).toHaveAttribute('href','/admin');
  await expect(page.getByRole('link',{name:'Search gifts'})).toHaveAttribute('href','/shop?collection=all#catalog-search');
});

test('footer omits Explore and uses approved accessible icon destinations only', async ({ page }) => {
  await mockCatalog(page);
  await page.route('**/api/v1/public/site-content', route => route.fulfill({ headers, json: { ok: true, data: { contact, featuredReviews: [], faq: [], policies: {} } } }));
  await page.goto('/'); const footer = page.getByRole('contentinfo');
  await expect(footer.getByText('Explore', { exact: true })).toHaveCount(0);
  const information=footer.getByRole('navigation',{name:'Information'}).getByRole('link');
  await expect(information).toHaveCount(9);
  expect(await information.evaluateAll(links=>links.map(link=>link.getAttribute('href')))) .toEqual(['/track-order','/contact#questions','/customize','/about','/privacy-policy','/refund-policy','/shipping-policy','/terms-of-service','/contact']);
  // Fixed merchant contacts are code-managed; forged site-content contacts must
  // not replace them with the synthetic fixture's account.
  await expect(footer.getByRole('link', { name: 'Instagram', exact: true })).toHaveAttribute('href', publicContacts.instagram);
  await expect(footer.getByRole('link', { name: 'WhatsApp', exact: true })).toHaveAttribute('href', `https://wa.me/${publicContacts.whatsapp.replace('+', '')}`);
  await expect(footer.getByRole('link', { name: 'Email Tap & Wrap', exact: true })).toHaveAttribute('href', `mailto:${publicContacts.email}`);
  expect(publicContacts.instagram).not.toBe(contact.instagram);
  for (const name of ['Instagram', 'WhatsApp', 'Email Tap & Wrap']) {
    const icon = footer.getByRole('link', { name, exact: true });
    await expect(icon.locator('svg')).toHaveAttribute('aria-hidden', 'true');
    const box = await icon.boundingBox(); expect(box.width).toBeGreaterThanOrEqual(44); expect(box.height).toBeGreaterThanOrEqual(44);
  }
});

test('retired business claims in legacy content cannot override the current statistic', async ({page}) => {
  await mockCatalog(page);await developerFixture(page,{trustStatistics:claims});await page.goto('/');
  await expect(page.locator('.studio-reviews').getByText('Business rating 4.9 out of 5',{exact:true})).toHaveCount(1);
  await expect(page.locator('.studio-reviews').getByText('10,000+ happy customers',{exact:true})).toBeVisible();
  await expect(page.locator('.studio-reviews')).not.toContainText('Returning Customers');
});

import { expect, test } from '@playwright/test';

const isNarrow = (width: number | undefined) => (width ?? 0) < 1024;

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.waitForLoadState('networkidle');
});

test('header shows logo, search, account and bag (FR-1.3)', async ({ page }) => {
  const header = page.getByRole('banner');
  await expect(header.getByRole('link', { name: 'Zain Wear home' })).toBeVisible();
  await expect(header.getByRole('combobox', { name: 'Search products' })).toBeVisible();
  await expect(header.getByRole('link', { name: 'Your account' })).toBeVisible();
  await expect(header.getByRole('button', { name: 'Bag, empty' })).toBeVisible();
});

test('announcement bar states the delivery rule (FR-S.3)', async ({ page }) => {
  await expect(page.getByRole('banner').getByText('Free delivery all over Pakistan')).toBeVisible();
});

test('footer has help, policy and contact sections (FR-1.4)', async ({ page, viewport }) => {
  const footer = page.getByRole('contentinfo');
  const phone = (viewport?.width ?? 0) < 768;
  // Phones fold the footer sections into cards that open on tap.
  if (phone) {
    for (const summary of await footer.locator('summary').all()) await summary.click();
  }
  for (const name of ['Track your order', 'Shipping policy', 'Returns and exchanges', 'FAQs', 'Contact us', 'About us', 'Privacy policy', 'Terms and conditions']) {
    await expect(footer.getByRole('link', { name })).toBeVisible();
  }
  if (!phone) await expect(footer.getByRole('heading', { name: 'Get in touch' })).toBeVisible();
  await expect(footer.getByText('Cash on delivery')).toBeVisible();
});

test('hamburger menu opens, lists links and closes (NFR-1)', async ({ page, viewport }) => {
  const trigger = page.getByRole('button', { name: 'Open menu' });
  if (!isNarrow(viewport?.width)) {
    await expect(trigger).toBeHidden();
    return;
  }
  await trigger.click();
  const menu = page.getByRole('dialog', { name: 'Menu' });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Track your order' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('search submits to /search with the query', async ({ page }) => {
  const box = page.getByRole('banner').getByRole('combobox', { name: 'Search products' });
  await box.fill('fleece tracksuit');
  await box.press('Enter');
  await expect(page).toHaveURL(/\/search\?q=fleece\+tracksuit$/);
});

test('tap targets in the header are at least 44px (NFR-1)', async ({ page }) => {
  const targets = page.getByRole('banner').locator('a:visible, button:visible');
  const count = await targets.count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; i++) {
    const box = await targets.nth(i).boundingBox();
    if (!box) continue;
    expect.soft(Math.round(box.height), await targets.nth(i).getAttribute('aria-label') ?? await targets.nth(i).innerText()).toBeGreaterThanOrEqual(44);
  }
});

test('no horizontal scroll and no console errors', async ({ page, request }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  // /dev/ui exists only on the dev server; a production build (npm run start) answers 404.
  const devUi = (await request.get('/dev/ui')).ok();
  for (const path of devUi ? ['/', '/dev/ui'] : ['/']) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, path).toBe(0);
  }
  expect(errors).toEqual([]);
});

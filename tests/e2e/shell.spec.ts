import { expect, test } from '@playwright/test';

const isNarrow = (width: number | undefined) => (width ?? 0) < 1024;

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.waitForLoadState('networkidle');
});

test('header shows logo, search, account and bag (FR-1.3)', async ({ page }) => {
  const header = page.getByRole('banner');
  await expect(header.getByRole('link', { name: 'Zain Wear home' })).toBeVisible();
  await expect(header.getByRole('searchbox', { name: 'Search products' })).toBeVisible();
  await expect(header.getByRole('link', { name: 'Your account' })).toBeVisible();
  await expect(header.getByRole('link', { name: 'Bag, empty' })).toBeVisible();
});

test('announcement bar states the delivery rule (FR-S.3)', async ({ page }) => {
  await expect(page.getByRole('banner').getByText('Free delivery all over Pakistan')).toBeVisible();
});

test('footer has help, policy and contact sections (FR-1.4)', async ({ page }) => {
  const footer = page.getByRole('contentinfo');
  for (const name of ['Track your order', 'Shipping policy', 'Returns and exchanges', 'FAQs', 'Contact us', 'About us', 'Privacy policy', 'Terms and conditions']) {
    await expect(footer.getByRole('link', { name })).toBeVisible();
  }
  await expect(footer.getByRole('heading', { name: 'Get in touch' })).toBeVisible();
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
  const box = page.getByRole('banner').getByRole('searchbox', { name: 'Search products' });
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

test('no horizontal scroll and no console errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  for (const path of ['/', '/dev/ui']) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, path).toBe(0);
  }
  expect(errors).toEqual([]);
});

// Regression: the footer logo once rendered black on the black footer.
test('footer logo is visible against the footer background', async ({ page }) => {
  const colors = await page.evaluate(() => {
    const footer = document.querySelector('footer')!;
    const logo = footer.querySelector('span[aria-hidden]')!.parentElement!;
    return { text: getComputedStyle(logo).color, bg: getComputedStyle(footer).backgroundColor };
  });
  expect(colors.text).not.toBe(colors.bg);
});

import { expect, test } from '@playwright/test';

test('home page shows hero, benefits, editorial sections, ordering steps, and 2026 footer', async ({ page }) => {
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(main.getByRole('img').first()).toBeVisible();

  for (const text of ['Open before you pay', 'Cash on delivery', 'Every order confirmed']) {
    await expect(main.getByText(text, { exact: true })).toBeVisible();
  }
  await expect(page.locator('#how-it-works ol > li')).toHaveCount(3);
  await expect(page.getByRole('contentinfo')).toContainText(/2026/);
});

test('"How ordering works" jumps to the steps', async ({ page }) => {
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  const jump = page.getByRole('link', { name: 'How ordering works' });
  test.skip((await jump.count()) === 0, 'active banners replace the hero and its "How ordering works" link');
  await jump.click();
  await expect(page).toHaveURL(/#how-it-works$/);
  await expect(page.getByRole('heading', { level: 2, name: 'How ordering works' })).toBeInViewport();
});

test('hero primary action links to catalog (/shop or active category) or contact fallback', async ({ page }) => {
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  const main = page.getByRole('main');
  const shopCta = main.getByRole('link', { name: /Shop tracksuits/i }).first();
  if ((await shopCta.count()) > 0) {
    const href = await shopCta.getAttribute('href');
    expect(href).toMatch(/^\/(shop|[a-z0-9-]+)$/);
  } else {
    const contactCta = main.getByRole('link', { name: 'Contact us' }).first();
    await expect(contactCta).toHaveAttribute('href', '/contact');
  }
});

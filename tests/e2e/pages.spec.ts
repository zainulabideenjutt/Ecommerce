import { expect, test } from '@playwright/test';

// Regression: the header's account icon used to lead to a bare "Not Found" or placeholder.
test('account icon opens the customer account / sign-in flow', async ({ page }) => {
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await page.getByRole('banner').getByRole('link', { name: 'Your account' }).click();
  await expect(page).toHaveURL(/\/account(\/login(\?next=%2Faccount)?)?$/);
  // Signed-out visitors are routed to customer Sign in / Create account (M4).
  await expect(page.getByRole('heading', { level: 1, name: /Welcome back to|Your account|Assalam-o-Alaikum/i })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Sign in' }).or(page.getByRole('link', { name: 'Sign in' })).first()).toBeVisible();
  await expect(page.getByText(/accounts are coming soon/i)).toHaveCount(0);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBe(0);
});

test('unknown links show the branded 404 page with a 404 status', async ({ page }) => {
  const response = await page.goto('/pages/does-not-exist');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1, name: "We couldn't find that page" })).toBeVisible();
  await expect(page.getByRole('banner').getByRole('link', { name: 'Zain Wear home' })).toBeVisible();
  await expect(page.getByRole('main').getByRole('link', { name: 'Go to the home page' })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBe(0);
});

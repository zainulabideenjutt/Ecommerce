import { expect, test } from '@playwright/test';

test('home page shows hero, benefits and ordering steps', async ({ page }) => {
  await page.goto('/');
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { level: 1, name: 'Tracksuits that keep up with you' })).toBeVisible();
  await expect(main.getByRole('img', { name: /tracksuit zip/ })).toBeVisible();
  for (const text of ['Open before you pay', 'Cash on delivery', 'Every order confirmed']) {
    await expect(main.getByText(text, { exact: true })).toBeVisible();
  }
  await expect(page.locator('#how-it-works ol > li')).toHaveCount(3);
});

test('"How ordering works" jumps to the steps', async ({ page }) => {
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await page.getByRole('link', { name: 'How ordering works' }).click();
  await expect(page).toHaveURL(/#how-it-works$/);
  await expect(page.getByRole('heading', { level: 2, name: 'How ordering works' })).toBeInViewport();
});

test('without a WhatsApp number the main action is "Contact us"', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('main').getByRole('link', { name: 'Contact us' }).first()).toHaveAttribute('href', '/contact');
});

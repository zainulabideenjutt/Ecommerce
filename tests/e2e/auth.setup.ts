import { expect, test as setup } from '@playwright/test';

// Signs in once as the dev admin and saves the session (playwright.dev/docs/auth),
// so admin tests don't each sign in and trip the 5-per-minute login limit.
import { ADMIN_STATE } from './auth-state';

setup('sign in as admin', async ({ page }) => {
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;
  setup.skip(!email || !password, 'ADMIN_EMAIL / ADMIN_PASSWORD not set in .env');
  await page.goto('/account');
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Email address').fill(email!);
  await page.getByLabel('Password', { exact: true }).fill(password!);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible({ timeout: 30_000 });
  await page.context().storageState({ path: ADMIN_STATE });
});

import { expect, test } from '@playwright/test';
import { ADMIN_STATE } from './auth-state';

// The dev admin comes from ADMIN_EMAIL / ADMIN_PASSWORD in .env (created by `npm run db:seed`).
const email = process.env.ADMIN_EMAIL ?? '';
const password = process.env.ADMIN_PASSWORD ?? '';
const noOverflow = () => document.documentElement.scrollWidth - document.documentElement.clientWidth;

test.describe('signed out', () => {
  test('visitors are sent to the unified sign-in page', async ({ page }) => {
    await page.goto('/admin/users');
    await expect(page).toHaveURL(/\/account\?next=%2Fadmin%2Fusers$/);
    await expect(page.getByRole('heading', { name: /Welcome back/ })).toBeVisible();
    expect(await page.evaluate(noOverflow)).toBe(0);
  });

  test('a wrong password shows a clear message', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-1280', 'one attempt is enough (5-per-minute sign-in limit)');
    await page.goto('/account');
    await page.waitForLoadState('networkidle');
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password', { exact: true }).fill('not-the-password-123');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: /Invalid email or password/i })).toBeVisible();
  });
});

test.describe('signed in as admin', () => {
  test.use({ storageState: ADMIN_STATE });
  test.skip(!email || !password, 'ADMIN_EMAIL / ADMIN_PASSWORD not set in .env');

  test('dashboard and Team page work at every size (FR-A8.1)', async ({ page, viewport }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/admin');
    await page.waitForLoadState('networkidle');
    await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();

    // The shadcn sidebar is a sheet below 768px.
    if ((viewport?.width ?? 0) < 768) await page.getByRole('button', { name: 'Toggle admin menu' }).click();
    await page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name: 'Team', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Team' })).toBeVisible();
    await expect(page.getByText(email).filter({ visible: true }).first()).toBeVisible();
    // Regression: the table and the phone cards both render role dropdowns; each visible one must keep its label.
    const roles = page.getByRole('combobox').filter({ visible: true });
    for (let i = 0; i < (await roles.count()); i++) await expect(roles.nth(i)).toHaveAccessibleName(/^Role for /);
    expect(await page.evaluate(noOverflow)).toBe(0);

    await page.goto('/admin/activity');
    await expect(page.getByRole('heading', { level: 1, name: 'Activity log' })).toBeVisible();
    expect(await page.evaluate(noOverflow)).toBe(0);
    expect(errors).toEqual([]);
  });

  test('adding a team member opens its own page, validates empty form, and navigates back', async ({ page }) => {
    await page.goto('/admin/users');
    await page.waitForLoadState('networkidle');
    await page.getByRole('link', { name: 'Add team member' }).click();
    await expect(page).toHaveURL(/\/admin\/users\/new$/);
    await expect(page.getByRole('link', { name: 'Back to team' })).toBeVisible();
    await page.getByRole('button', { name: 'Add team member' }).click();
    await expect(page.getByText('Enter a name')).toBeVisible();
    await expect(page.getByText('Use at least 10 characters')).toBeVisible();
    expect(await page.evaluate(noOverflow)).toBe(0);
    await page.getByRole('link', { name: 'Back to team' }).click();
    await expect(page).toHaveURL(/\/admin\/users$/);
  });
});

test('admin can sign out (own session, desktop only)', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-1280' || !email, 'one sign-in keeps under the rate limit');
  await page.goto('/account');
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/account$/);
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/account\?next=%2Fadmin$/);
});

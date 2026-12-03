import { expect, test, type Page } from '@playwright/test';
import sharpModule from 'sharp';
import { ADMIN_STATE } from './auth-state';

// Phase 3: an admin adds a product with sizes, a photo and stock, from phone to desktop.
const noOverflow = () => document.documentElement.scrollWidth - document.documentElement.clientWidth;
type Maker = (o: { create: { width: number; height: number; channels: 3; background: string } }) => { jpeg(): { toBuffer(): Promise<Buffer> } };

async function testCategoryId(page: Page): Promise<number> {
  const tree = (await (await page.request.get('/api/admin/categories')).json()).categories as Array<{ id: number; slug: string }>;
  const found = tree.find((c) => c.slug === 'e2e-tests');
  if (found) return found.id;
  const res = await page.request.post('/api/admin/categories', { data: { name: 'E2E tests', slug: 'e2e-tests', isActive: false } });
  return (await res.json()).id;
}

test.use({ storageState: ADMIN_STATE });
test.skip(!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD, 'ADMIN_EMAIL / ADMIN_PASSWORD not set in .env');

test('admin adds a product with sizes, a photo and stock, then deletes it (FR-A2.1–A2.4)', async ({ page, hasTouch }, testInfo) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await testCategoryId(page);
  const name = `E2E Tracksuit ${testInfo.project.name} ${Date.now()}`;
  const sku = `E2E-${testInfo.project.name.toUpperCase()}-${Date.now()}`;

  await page.goto('/admin/products/new');
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('link', { name: 'Back to products' })).toBeVisible();
  await page.getByLabel('Name', { exact: true }).fill(name);
  // On touch screens the select opens as a bottom sheet on a tap.
  const press = (l: ReturnType<Page['getByRole']>) => (hasTouch ? l.tap() : l.click());
  // networkidle can come before hydration finishes on the first dev compile, so retry the open.
  await expect(async () => {
    // Type-to-select: works however long the category list is (the option may be scrolled out of view).
    await press(page.getByRole('combobox', { name: 'Category' }));
    await expect(page.getByRole('listbox')).toBeVisible({ timeout: 1500 });
    await page.keyboard.type('E2E tests', { delay: 60 });
    await page.keyboard.press('Enter');
    await expect(page.getByRole('combobox', { name: 'Category' })).toContainText('E2E tests', { timeout: 1500 });
  }).toPass({ timeout: 30_000 });
  await page.getByLabel('Price (Rs.)').fill('4999');
  await page.getByRole('switch', { name: /Comes in different sizes/ }).click();
  await page.getByRole('button', { name: 'M', exact: true }).click();
  await page.getByRole('button', { name: 'L', exact: true }).click();
  await page.getByLabel('SKU for M').fill(`${sku}-M`);
  await page.getByLabel('SKU for L').fill(`${sku}-L`);
  await page.getByLabel('Opening stock for M').fill('1');
  await page.getByLabel('Opening stock for L').fill('8');
  expect(await page.evaluate(noOverflow)).toBe(0);
  await page.getByRole('button', { name: 'Add product' }).click();
  await expect(page).toHaveURL(/\/admin\/products\/\d+$/, { timeout: 20_000 });
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Back to products' })).toBeVisible();

  // Photo: uploaded, turned into WebP by the queue, then shown.
  const photo = await (sharpModule as unknown as Maker)({ create: { width: 800, height: 1000, channels: 3, background: '#333333' } }).jpeg().toBuffer();
  await page.locator('[aria-labelledby=photos-title] input[type=file]').setInputFiles({ name: 'front.jpg', mimeType: 'image/jpeg', buffer: photo });
  await expect(page.getByRole('img', { name: `${name}, photo 1` })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: 'Move Photo 1 (main)' })).toBeVisible();

  // Stock adjust from inside the product form (its dialog must not nest forms).
  await page.getByRole('button', { name: `Adjust stock for ${sku}-L` }).click();
  await page.getByLabel('Amount (use − to remove)').fill('2');
  await page.getByLabel('Reason (optional)').fill('E2E delivery');
  await page.getByRole('button', { name: 'Save stock' }).click();
  await expect(page.getByText(`${sku}-L: stock is now 10`)).toBeVisible();

  // Stock history sheet shows the logged movement.
  await page.getByRole('button', { name: `Stock history for ${sku}-L` }).click();
  await expect(page.getByRole('dialog', { name: 'Stock history' })).toBeVisible();
  await expect(page.getByText('E2E delivery')).toBeVisible();
  await expect(page.getByText('Stock: 10')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Stock history' })).toBeHidden();

  // M has 1 left, so it shows on the low-stock page.
  await page.goto('/admin/inventory');
  await page.waitForLoadState('networkidle');
  await expect(page.getByText(`${sku}-M`).filter({ visible: true }).first()).toBeVisible();
  expect(await page.evaluate(noOverflow)).toBe(0);

  // Soft delete.
  await page.goBack();
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('button', { name: 'Delete product' }).click();
  await expect(page).toHaveURL(/\/admin\/products$/, { timeout: 20_000 });
  await expect(page.getByRole('link', { name: new RegExp(name) })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('catalog pages fit every screen and use dedicated new/back pages with photo picker', async ({ page }) => {
  test.setTimeout(60_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  for (const path of ['/admin/products', '/admin/categories', '/admin/brands', '/admin/attributes', '/admin/inventory']) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(await page.evaluate(noOverflow), path).toBe(0);
  }

  // Categories: Add category -> dedicated page with Back button + photo picker before saving.
  await page.goto('/admin/categories');
  await page.waitForLoadState('networkidle');
  await page.getByRole('link', { name: 'Add category' }).click();
  await expect(page).toHaveURL(/\/admin\/categories\/new$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Choose photo' })).toBeVisible();
  expect(await page.evaluate(noOverflow)).toBe(0);
  await page.getByRole('link', { name: 'Back to categories' }).click();
  await expect(page).toHaveURL(/\/admin\/categories$/);

  // Brands & Attributes dedicated new pages with Back buttons.
  await page.goto('/admin/brands/new');
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('link', { name: 'Back to brands' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Choose photo' })).toBeVisible();
  expect(await page.evaluate(noOverflow)).toBe(0);

  await page.goto('/admin/attributes/new');
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('link', { name: 'Back to sizes & colours' })).toBeVisible();
  expect(await page.evaluate(noOverflow)).toBe(0);
  expect(errors).toEqual([]);
});

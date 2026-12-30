import { expect, test, type Page } from '@playwright/test';

// App-style shell on phones and tablets: the tab bar stays on every tab (sign-in included), Bag opens
// the bag drawer above the tab bar, and the floating WhatsApp button opens a chat with "Hi" typed in.

const isNarrow = (width: number | undefined) => (width ?? 0) < 1024;
// CSS locators: while the bag drawer (a modal) is open, the page behind it is aria-hidden.
const tabBar = (page: Page) => page.locator('[data-bottom-nav]');
const bagTab = (page: Page) => tabBar(page).locator('button[aria-haspopup="dialog"]');

test('signed-out /account uses the split-screen auth view with no overflow', async ({ page, viewport }) => {
  await page.goto('/account');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Welcome back');
  await expect(page.getByRole('link', { name: 'Back to store' })).toHaveAttribute('href', '/');
  await expect(page.getByRole('banner')).toHaveCount(0);
  await expect(tabBar(page)).toHaveCount(0);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBe(0);

  await page.goto('/account/forgot-password');
  await expect(page.getByRole('banner').getByRole('combobox', { name: 'Search products' })).toBeVisible();
  await expect(page.getByRole('contentinfo').locator('details, h2, h3').first()).toBeAttached();
  if (isNarrow(viewport?.width)) {
    await expect(tabBar(page)).toBeVisible();
    await expect(tabBar(page).getByRole('link', { name: 'Account' })).toHaveAttribute('aria-current', 'page');
  } else {
    await expect(tabBar(page)).toBeHidden();
  }
});

test('Bag opens the bag above the tab bar, and the tabs keep working', async ({ page, viewport }) => {
  test.skip(!isNarrow(viewport?.width), 'the tab bar is for phones and tablets');
  await page.goto('/shop');
  await page.waitForLoadState('networkidle');
  const drawer = page.getByTestId('cart-drawer');

  await bagTab(page).click();
  await expect(drawer).toBeVisible();
  await expect(tabBar(page)).toBeVisible();
  await expect(bagTab(page)).toHaveAttribute('aria-expanded', 'true');
  // Bag is the only lit tab while the drawer is open.
  await expect(tabBar(page).locator('[aria-current="page"]')).toHaveCount(0);
  // The drawer ends where the tab bar starts, so the bar stays fully visible.
  await expect
    .poll(async () => {
      const d = await drawer.boundingBox();
      const b = await tabBar(page).boundingBox();
      return d && b ? Math.round(d.y + d.height - b.y) : null;
    })
    .toBe(0);

  // Bag again closes it, like the X.
  await bagTab(page).click();
  await expect(drawer).toBeHidden();
  await expect(bagTab(page)).toHaveAttribute('aria-expanded', 'false');

  // Another tab closes the bag and opens that tab; Back then returns to the shop, not to the bag.
  await bagTab(page).click();
  await expect(drawer).toBeVisible();
  await tabBar(page).locator('a[href="/"]').click();
  await expect(page).toHaveURL((url) => url.pathname === '/');
  await expect(drawer).toBeHidden();
  await expect(tabBar(page).getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page');
  await page.goBack();
  await expect(page).toHaveURL((url) => url.pathname === '/shop');
  await expect(drawer).toBeHidden();
});

test('floating WhatsApp button opens a chat with "Hi" typed in', async ({ page, viewport }) => {
  await page.goto('/');
  const fab = page.getByTestId('whatsapp-fab');
  const footerWhatsApp = page.getByRole('contentinfo').locator('a[href^="https://wa.me/"]').first();
  if ((await footerWhatsApp.count()) === 0) {
    // No WhatsApp number in Settings: no button either.
    await expect(fab).toHaveCount(0);
    return;
  }
  const chatUrl = await footerWhatsApp.getAttribute('href');
  await expect(fab).toHaveAttribute('href', `${chatUrl}?text=Hi`);
  await expect(fab).toHaveAttribute('target', '_blank');
  await expect(fab).toHaveAccessibleName('Chat with us on WhatsApp');

  const width = viewport?.width ?? 0;
  const height = viewport?.height ?? 0;
  await expect
    .poll(async () => {
      const f = await fab.boundingBox();
      if (!f) return null;
      const right = Math.round(width - (f.x + f.width));
      if (!isNarrow(width)) return { right, bottom: Math.round(height - (f.y + f.height)) };
      const b = await tabBar(page).boundingBox();
      // On phones it floats 16px above the tab bar.
      return { right, bottom: b ? Math.round(b.y - (f.y + f.height)) : null };
    })
    .toEqual(isNarrow(width) ? { right: 16, bottom: 16 } : { right: 24, bottom: 24 });
});

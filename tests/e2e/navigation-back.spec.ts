import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { ADMIN_STATE } from "./auth-state";
import { attachErrorCollectors, uniqueSuffix } from "./helpers/assertions";
import { cleanupDbRows, findUserIdByEmail } from "./helpers/db";
import {
  MUTATION_HEADERS,
  apiJson,
  cleanupCatalogFixture,
  createEmptyCleanupBag,
  seedCatalogFixture,
  type CleanupCatalogBag,
} from "./helpers/fixtures";

// Back behaves like an app: listings come back as you left them, and an open sheet or dialog
// closes first.

async function seedTwoProducts(admin: APIRequestContext, suffix: string, bag: CleanupCatalogBag) {
  const cat = await apiJson<{ id: number; slug: string }>(admin, "POST", "/api/admin/categories", {
    name: `Back Cat ${suffix}`,
    slug: `back-cat-${suffix}`,
    isActive: true,
  });
  bag.categoryIds.push(cat.id);
  const names: string[] = [];
  for (const [i, price] of [300_000, 900_000].entries()) {
    const p = await seedCatalogFixture(admin, `bk-${i}-${suffix}`, {
      categoryId: cat.id,
      brandId: null,
      name: `Backtrack ${suffix} ${i === 0 ? "Budget" : "Premium"}`,
      price,
      imageCount: 1,
    });
    bag.productIds.push(p.product.id);
    if (p.tagId) bag.tagIds.push(p.tagId);
    names.push(p.product.name);
  }
  return { categorySlug: cat.slug, budget: names[0]!, premium: names[1]! };
}

async function sortBy(page: Page, label: string) {
  await page.getByRole("combobox", { name: "Sort by" }).click();
  await page.getByRole("option", { name: label }).click();
}

const firstCardTitle = (page: Page) => page.locator("article").first();

test.describe("Back navigation", () => {
  let admin: APIRequestContext;
  const bag = createEmptyCleanupBag();
  let fixture: Awaited<ReturnType<typeof seedTwoProducts>>;

  test.beforeAll(async ({ playwright }, testInfo) => {
    admin = await playwright.request.newContext({ baseURL: testInfo.project.use.baseURL, storageState: ADMIN_STATE });
    fixture = await seedTwoProducts(admin, uniqueSuffix(testInfo.project.name), bag);
  });

  test.afterAll(async () => {
    await cleanupCatalogFixture(admin, bag);
    await admin.dispose();
  });

  test("shop keeps the sort picked on the page after Back from a product", async ({ page }) => {
    const errors = attachErrorCollectors(page);
    await page.goto(`/shop?category=${fixture.categorySlug}`);
    await page.waitForLoadState("networkidle");
    await sortBy(page, "Price: High to Low");
    await expect(page).toHaveURL(/sort=price_desc/);
    await expect(firstCardTitle(page)).toContainText(fixture.premium);

    await firstCardTitle(page).getByRole("link").first().click();
    await expect(page).toHaveURL(/\/back-cat-[^/]+\/[^/?]+$/);
    await page.goBack();

    await expect(page).toHaveURL(new RegExp(`/shop\\?category=${fixture.categorySlug}&sort=price_desc$`));
    await expect(page.getByRole("combobox", { name: "Sort by" })).toContainText("Price: High to Low");
    await expect(firstCardTitle(page)).toContainText(fixture.premium);
    errors.assertClean();
  });

  test("search keeps its query and sort after Back from a product", async ({ page }) => {
    const errors = attachErrorCollectors(page);
    const q = fixture.premium.split(" ").slice(0, 2).join(" ");
    await page.goto(`/search?q=${encodeURIComponent(q)}`);
    await page.waitForLoadState("networkidle");
    await sortBy(page, "Price: High to Low");
    await expect(page).toHaveURL(/sort=price_desc/);
    await expect(firstCardTitle(page)).toContainText(fixture.premium);

    await firstCardTitle(page).getByRole("link").first().click();
    await expect(page).toHaveURL(/\/back-cat-[^/]+\/[^/?]+$/);
    await page.goBack();

    await expect(page).toHaveURL(/\/search\?q=[^&]+&sort=price_desc$/);
    await expect(page.getByRole("combobox", { name: "Sort by" })).toContainText("Price: High to Low");
    await expect(firstCardTitle(page)).toContainText(fixture.premium);
    errors.assertClean();
  });

  test("Back closes an open Quick View, and its links leave no extra Back step", async ({ page }) => {
    const errors = attachErrorCollectors(page);
    const listing = `/shop?category=${fixture.categorySlug}`;
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    await page.goto(listing);
    await page.waitForLoadState("networkidle");
    const quickView = page.getByRole("button", { name: `Quick view ${fixture.premium}` });
    const dialog = page.getByRole("dialog");

    // Back closes it and stays on the page.
    await quickView.click();
    await expect(dialog).toBeVisible();
    await page.goBack();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(new RegExp(`${listing.replace("?", "\\?")}$`));

    // Closed with Escape: the next Back leaves the page (no dead step left behind).
    await quickView.click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    // A link inside: product page, then one Back returns to the listing, the next to home.
    await quickView.click();
    await dialog.getByRole("link", { name: /View full product details/ }).click();
    await expect(page).toHaveURL(/\/back-cat-[^/]+\/[^/?]+$/);
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`${listing.replace("?", "\\?")}$`));
    await expect(dialog).toBeHidden();
    await page.goBack();
    await expect(page).toHaveURL(/\/$/);
    errors.assertClean();
  });

  test("phone menu: Back closes it; a link inside goes back to this page in one step", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("desktop"), "the menu button is for phones and tablets");
    const errors = attachErrorCollectors(page);
    await page.goto("/shop");
    await page.waitForLoadState("networkidle");
    const menu = page.getByRole("dialog");

    await page.getByRole("button", { name: "Open menu" }).click();
    await expect(menu).toBeVisible();
    await page.goBack();
    await expect(menu).toBeHidden();
    await expect(page).toHaveURL(/\/shop$/);

    await page.getByRole("button", { name: "Open menu" }).click();
    await menu.getByRole("link", { name: "Track your order" }).click();
    await expect(page).toHaveURL(/\/orders\/track$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/shop$/);
    await expect(menu).toBeHidden();
    errors.assertClean();
  });
});

test("My orders opens the account's orders when signed in, this device's orders for guests", async ({
  browser,
}, testInfo) => {
  const ctx = await browser.newContext({ ...testInfo.project.use, storageState: undefined });
  const page = await ctx.newPage();
  const suffix = uniqueSuffix(testInfo.project.name);
  const email = `e2e.myorders.${suffix}@zainwear.test`;
  const userIds: string[] = [];
  const myOrders = page.getByRole("main").getByRole("link", { name: "My orders" });
  try {
    await page.goto("/orders/track");
    await expect(myOrders).toHaveAttribute("href", "/orders/recent");

    const res = await page.request.post("/api/auth/sign-up/email", {
      data: { name: "My Orders Check", email, password: `MyOrders#${suffix}1` },
      headers: MUTATION_HEADERS,
    });
    expect(res.ok()).toBe(true);
    const userId = findUserIdByEmail(email);
    if (userId) userIds.push(userId);

    await page.goto("/orders/track");
    await expect(myOrders).toHaveAttribute("href", "/account/orders");
    await myOrders.click();
    await expect(page).toHaveURL(/\/account\/orders$/);
  } finally {
    await ctx.close();
    cleanupDbRows({ userIds });
  }
});

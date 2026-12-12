import { expect, test } from "@playwright/test";
import { ADMIN_STATE } from "./auth-state";
import { assertImagesLoaded, assertNoOverflow, attachErrorCollectors, randomPkPhone, visibleButton } from "./helpers/assertions";
import { cleanupDbRows, clearRateLimits } from "./helpers/db";
import { apiJson, cleanupCatalogFixture, createEmptyCleanupBag } from "./helpers/fixtures";

// NFR-2: one real purchase on each supported engine (projects in playwright.config.ts): iPhone Safari,
// Android Chrome, desktop Firefox and desktop Chrome. Edge uses the same engine as Chrome.
// Run it with `npm run test:e2e:browsers`.

test.skip(!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD, "ADMIN_EMAIL / ADMIN_PASSWORD not set in .env");

test("a shopper browses, adds to the bag and places a COD order", async ({ page, playwright }, testInfo) => {
  test.setTimeout(120_000);
  clearRateLimits(["checkout%", "order%"]);
  const errors = attachErrorCollectors(page);
  const admin = await playwright.request.newContext({ baseURL: testInfo.project.use.baseURL, storageState: ADMIN_STATE });
  const code = `${testInfo.project.name.replace(/[^a-z]/g, "").slice(0, 8)}${Date.now().toString(36).slice(-5)}`;
  const category = await apiJson<{ id: number; slug: string }>(admin, "POST", "/api/admin/categories", { name: `Browsers QA ${code}`, slug: `browsers-qa-${code}` });
  const product = await apiJson<{ id: number; slug: string }>(admin, "POST", "/api/admin/products", {
    name: `Browser Tracksuit ${code}`,
    slug: `browser-tracksuit-${code}`,
    categoryId: category.id,
    price: 349_900,
    status: "published",
    variants: [{ sku: `BRW-${code.toUpperCase()}`, stock: 5 }],
  });
  const orderNumbers: string[] = [];
  try {
    for (const path of ["/", "/shop", "/search?q=tracksuit", "/account/login"]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      await expect(page.getByRole("heading", { level: 1 }).first()).toHaveText(/\S/);
      await assertNoOverflow(page, path);
    }
    await page.goto("/shop");
    await page.waitForLoadState("networkidle");
    await assertImagesLoaded(page);

    await page.goto(`/${category.slug}`);
    await page.getByRole("article").filter({ hasText: code }).getByRole("link").first().click();
    await expect(page.getByRole("heading", { level: 1, name: `Browser Tracksuit ${code}` })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await visibleButton(page, "Add to bag").first().click();
    await expect(page.getByTestId("cart-drawer")).toBeVisible();
    await page.goto("/checkout");
    await page.waitForLoadState("networkidle");
    await page.getByLabel("Full name").fill("Ayesha Khan");
    await page.getByLabel("Mobile number").fill(randomPkPhone());
    await page.getByRole("combobox", { name: "City" }).click();
    await page.getByRole("option", { name: "Lahore", exact: true }).click();
    await page.getByLabel("Full address").fill("House 12, Street 4, Model Town");
    await expect(page.getByTestId("checkout-total")).toHaveText("Rs. 3,499");
    await page.getByRole("radio", { name: /Cash on Delivery/ }).check();
    await assertNoOverflow(page, "/checkout");
    await visibleButton(page, "Place order").first().click();
    await expect(page).toHaveURL(/\/order-received\/\d+/, { timeout: 20_000 });
    orderNumbers.push((await page.getByTestId("order-number").innerText()).trim());
    await assertNoOverflow(page, "order received");
    errors.assertClean();
  } finally {
    await cleanupCatalogFixture(admin, { ...createEmptyCleanupBag(), productIds: [product.id], categoryIds: [category.id] });
    await admin.dispose();
    cleanupDbRows({ orderNumbers });
  }
});

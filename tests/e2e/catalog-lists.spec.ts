import { expect, test } from "@playwright/test";
import { ADMIN_STATE } from "./auth-state";
import { cleanupCatalogFixture, MUTATION_HEADERS, seedCatalogFixture, type SeededCatalogFixture } from "./helpers/fixtures";

// FR-A2.4 / FR-A2.6: search and filters on the Low stock and Brands lists, and the product list
// narrowed from a brand's or tag's product count.
const noOverflow = () => document.documentElement.scrollWidth - document.documentElement.clientWidth;

test.use({ storageState: ADMIN_STATE });
test.skip(!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD, "ADMIN_EMAIL / ADMIN_PASSWORD not set in .env");

let fixture: SeededCatalogFixture;

test.beforeAll(async ({ playwright, baseURL }) => {
  const admin = await playwright.request.newContext({ baseURL, storageState: ADMIN_STATE });
  fixture = await seedCatalogFixture(admin, "lists", { withSizeAndColorVariants: true, primaryStock: 1, secondaryStock: 40, imageCount: 0, isFeatured: false, status: "draft" });
  await admin.dispose();
});

test.afterAll(async ({ playwright, baseURL }) => {
  if (!fixture) return;
  const admin = await playwright.request.newContext({ baseURL, storageState: ADMIN_STATE });
  // A deleted product still holds its brand and tags, so detach them before cleaning up.
  await admin.patch(`/api/admin/products/${fixture.product.id}`, { data: { brandId: null, tagIds: [] }, headers: MUTATION_HEADERS });
  await cleanupCatalogFixture(admin, fixture.bag);
  await admin.dispose();
});

test("low stock can be searched and filtered, and keeps the filters on Back", async ({ page }) => {
  test.setTimeout(60_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const [low, plenty, out] = fixture.product.variants.map((v) => v.sku) as [string, string, string];
  const shown = (sku: string) => page.getByText(sku, { exact: true }).filter({ visible: true });

  await page.goto("/admin/inventory");
  await page.waitForLoadState("networkidle");
  await page.getByRole("searchbox", { name: "Search product or SKU" }).fill(fixture.product.name);
  await expect(shown(low)).toBeVisible();
  await expect(shown(out)).toBeVisible();
  await expect(shown(plenty)).toHaveCount(0);

  await page.getByRole("button", { name: /^Sold out/ }).click();
  await expect(shown(out)).toBeVisible();
  await expect(shown(low)).toHaveCount(0);
  await expect(page).toHaveURL(/stock=out/);

  await page.getByRole("combobox", { name: "Product status" }).click();
  await page.getByRole("option", { name: "Published" }).click();
  await expect(page.getByText("No variants match")).toBeVisible();
  await page.getByRole("combobox", { name: "Product status" }).click();
  await page.getByRole("option", { name: "Draft" }).click();
  await expect(shown(out)).toBeVisible();
  expect(await page.evaluate(noOverflow)).toBe(0);

  await page.getByRole("link", { name: fixture.product.name }).filter({ visible: true }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/products/${fixture.product.id}$`), { timeout: 30_000 });
  await page.waitForLoadState("networkidle");
  await page.goBack();
  await expect(page).toHaveURL(/stock=out/);
  await expect(page.getByRole("searchbox", { name: "Search product or SKU" })).toHaveValue(fixture.product.name);
  await expect(shown(out)).toBeVisible();
  await expect(shown(low)).toHaveCount(0);

  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page).toHaveURL(/\/admin\/inventory$/);
  await expect(page.getByRole("searchbox", { name: "Search product or SKU" })).toHaveValue("");
  expect(errors).toEqual([]);
});

test("brand search leads to that brand's products, with a removable chip", async ({ page }) => {
  test.setTimeout(60_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const { brands } = (await (await page.request.get("/api/admin/brands")).json()) as { brands: Array<{ id: number; name: string; slug: string }> };
  const brand = brands.find((b) => b.id === fixture.brandId)!;

  await page.goto("/admin/brands");
  await page.waitForLoadState("networkidle");
  await page.getByRole("searchbox", { name: "Search brands" }).fill(brand.name);
  const card = page.getByTestId(`brand-card-${brand.slug}`);
  await expect(page.getByRole("list", { name: "Brands" }).getByRole("listitem")).toHaveCount(1);
  await expect(card.getByRole("link", { name: `Edit ${brand.name}` })).toHaveAttribute("href", `/admin/brands/${brand.id}`);
  await page.getByRole("radio", { name: "Without products" }).click();
  await expect(page.getByText("No brands match")).toBeVisible();
  await page.getByRole("radio", { name: "With products" }).click();
  expect(await page.evaluate(noOverflow)).toBe(0);

  await card.getByRole("link", { name: "1 product" }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/products\\?brandId=${brand.id}$`));
  const chip = page.getByRole("link", { name: `Remove brand filter ${brand.name}` });
  await expect(chip).toBeVisible();
  await expect(page.getByRole("link", { name: new RegExp(fixture.product.name) }).filter({ visible: true }).first()).toBeVisible();

  // Searching keeps the brand filter.
  await page.waitForLoadState("networkidle");
  await page.getByRole("searchbox", { name: "Search products" }).fill("Zain");
  await page.getByRole("searchbox", { name: "Search products" }).press("Enter");
  await expect(page).toHaveURL(new RegExp(`brandId=${brand.id}`));
  await expect(page).toHaveURL(/q=Zain/);
  await expect(chip).toBeVisible();
  expect(await page.evaluate(noOverflow)).toBe(0);
  await chip.click();
  await expect(page).not.toHaveURL(/brandId/);

  await page.goto(`/admin/products?tagId=${fixture.tagId}`);
  await expect(page.getByRole("link", { name: /^Remove tag filter/ })).toBeVisible();
  expect(errors).toEqual([]);
});

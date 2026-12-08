import { expect, test } from "@playwright/test";
import { ADMIN_STATE } from "./auth-state";
import { attachErrorCollectors, uniqueSuffix } from "./helpers/assertions";
import { MUTATION_HEADERS, apiJson, cleanupCatalogFixture, createEmptyCleanupBag, seedCatalogFixture } from "./helpers/fixtures";

// FR-4.3, FR-A2.7: admin builds a size guide; the product page opens it in a panel
// on the same page (bottom sheet on phones, side panel on desktop).

const noOverflow = () => document.documentElement.scrollWidth - document.documentElement.clientWidth;

test.skip(!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD, "ADMIN_EMAIL / ADMIN_PASSWORD not set in .env");

test("admin builds a size guide and shoppers open it without leaving the product", async ({ browser, playwright }, testInfo) => {
  test.setTimeout(120_000);
  const admin = await playwright.request.newContext({ baseURL: testInfo.project.use.baseURL, storageState: ADMIN_STATE });
  const bag = createEmptyCleanupBag();
  const suffix = uniqueSuffix(testInfo.project.name);
  const guideName = `QA Guide ${suffix}`;
  let guideId: number | null = null;

  const adminPage = await browser.newPage({ storageState: ADMIN_STATE, viewport: testInfo.project.use.viewport ?? undefined });
  const adminErrors = attachErrorCollectors(adminPage);
  try {
    const f = await seedCatalogFixture(admin, `sg-${suffix}`, { withSizeAndColorVariants: true, primaryStock: 5, secondaryStock: 5 });
    bag.productIds.push(f.product.id);
    bag.categoryIds.push(f.categoryId);
    bag.brandIds.push(f.brandId);
    bag.tagIds.push(f.tagId);

    // ── Admin: build the guide ────────────────────────────────────────────
    await adminPage.goto("/admin/size-guides/new");
    await adminPage.waitForLoadState("networkidle");
    await expect(adminPage.getByRole("heading", { level: 1, name: "New size guide" })).toBeVisible();
    await adminPage.getByLabel("Name", { exact: true }).fill(guideName);
    await adminPage.getByLabel("Fit note (optional)").fill("Regular fit.");
    await adminPage.getByLabel("Measurement 3 name").fill("Waist");
    await adminPage.getByRole("button", { name: "Remove measurement Waist" }).click();
    await adminPage.getByLabel("Size name, row 1").fill("M");
    await adminPage.getByLabel("Chest for M (cm)").fill("96.5");
    await adminPage.getByLabel("Length for M (cm)").fill("68");
    await adminPage.getByRole("button", { name: "Add size", exact: true }).click();
    await adminPage.getByLabel("Size name, row 2").fill("L");
    await adminPage.getByLabel("Chest for L (cm)").fill("102");
    // Preview converts to inches.
    await adminPage.getByRole("radio", { name: "inches" }).click();
    await expect(adminPage.getByRole("cell", { name: "38", exact: true })).toBeVisible();
    expect(await adminPage.evaluate(noOverflow)).toBe(0);

    await adminPage.getByRole("button", { name: "Add size guide" }).click();
    await adminPage.waitForURL(/\/admin\/size-guides\/\d+$/);
    guideId = Number(adminPage.url().split("/").pop());
    await expect(adminPage.getByRole("heading", { level: 1, name: guideName })).toBeVisible();

    // Attach it to the product's category.
    await apiJson(admin, "PATCH", `/api/admin/categories/${f.categoryId}`, { sizeGuideId: guideId });
    await adminPage.goto("/admin/attributes?tab=size-guides");
    await expect(adminPage.getByText(guideName).filter({ visible: true }).first()).toBeVisible();
    await expect(adminPage.getByText(/1 category · 0 products/).filter({ visible: true }).first()).toBeVisible();
    expect(adminErrors.pageErrors).toEqual([]);

    // ── Shopper: open it on the product page ──────────────────────────────
    const shopper = await browser.newPage({ viewport: testInfo.project.use.viewport ?? undefined, hasTouch: testInfo.project.use.hasTouch });
    const errors = attachErrorCollectors(shopper);
    await shopper.goto(f.product.url);
    await shopper.waitForLoadState("networkidle");
    const url = shopper.url();
    await shopper.getByRole("radio", { name: "M", exact: true }).first().click();

    await expect(async () => {
      await shopper.getByRole("button", { name: "Size guide" }).first().click();
      await expect(shopper.getByRole("dialog", { name: "Size guide" })).toBeVisible({ timeout: 3000 });
    }).toPass({ timeout: 20_000 });
    const panel = shopper.getByRole("dialog", { name: "Size guide" });
    expect(shopper.url()).toBe(url);
    await expect(panel).toContainText(guideName);
    await expect(panel).toContainText("Regular fit.");
    const mRow = panel.locator("tr[data-picked]");
    await expect(mRow).toContainText("Your pick");
    await expect(mRow).toContainText("96.5");
    await panel.getByRole("radio", { name: "inches" }).click();
    await expect(mRow).toContainText("38");
    await expect(mRow).toContainText("26.8");
    await panel.getByRole("button", { name: "Got it" }).click();
    await expect(panel).toBeHidden();
    expect(shopper.url()).toBe(url);
    expect(await shopper.evaluate(noOverflow)).toBe(0);
    expect(errors.pageErrors).toEqual([]);
    await shopper.close();
  } finally {
    await adminPage.close();
    if (guideId) await admin.delete(`/api/admin/size-guides/${guideId}`, { headers: MUTATION_HEADERS }).catch(() => {});
    await cleanupCatalogFixture(admin, bag);
    await admin.dispose();
  }
});

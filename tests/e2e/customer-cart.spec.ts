import { expect, test } from "@playwright/test";
import { ADMIN_STATE } from "./auth-state";
import {
  assertNoOverflow,
  attachErrorCollectors,
  randomPkPhone,
  toPlus92,
  uniqueSuffix,
  visibleButton,
} from "./helpers/assertions";
import { cleanupDbRows, clearRateLimits, findUserIdByPhone } from "./helpers/db";
import { cleanupCatalogFixture, createEmptyCleanupBag, seedCatalogFixture } from "./helpers/fixtures";

// FR-5.1 / FR-7.1: the guest bag joins the account at sign-up, leaves the browser at sign-out and
// comes back at the next sign-in. The account here has a mobile number and no email.

test.skip(
  !process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD,
  "ADMIN_EMAIL / ADMIN_PASSWORD not set in .env",
);

test.beforeEach(() => {
  clearRateLimits(["auth:%", "phone-otp%"]);
});

test("bag follows a phone-only account across sign-out and sign-in", async ({ browser, playwright }, testInfo) => {
  test.setTimeout(90_000);
  const admin = await playwright.request.newContext({ baseURL: testInfo.project.use.baseURL, storageState: ADMIN_STATE });
  const bag = createEmptyCleanupBag();
  const userIds: string[] = [];
  const suffix = uniqueSuffix(testInfo.project.name);
  const localPhone = randomPkPhone();
  const password = `CartPass#${suffix}1`;

  const ctx = await browser.newContext({ ...testInfo.project.use, storageState: undefined });
  const page = await ctx.newPage();
  const errors = attachErrorCollectors(page);
  const bagButton = page.getByRole("banner").getByRole("button", { name: "Bag, 1 item" });

  try {
    const item = await seedCatalogFixture(admin, `cart-${suffix}`, {
      name: `Saved Bag ${suffix}`,
      primaryStock: 4,
      imageCount: 1,
    });
    bag.productIds.push(item.product.id);
    bag.categoryIds.push(item.categoryId);
    bag.brandIds.push(item.brandId);
    bag.tagIds.push(item.tagId);

    // Guest adds to the bag.
    await page.goto(item.product.url);
    await page.waitForLoadState("networkidle");
    await visibleButton(page, "Add to bag").click();
    await expect(page.getByTestId("cart-drawer")).toContainText(item.product.name);

    // Phone-only sign-up merges it into the account.
    await page.goto("/account/register");
    await page.waitForLoadState("networkidle");
    await page.getByLabel("Full name").fill("Hamza Tariq");
    await page.locator("#signup-phone").fill(localPhone);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByLabel("Confirm password").fill(password);
    const merged = page.waitForResponse((r) => r.url().endsWith("/api/cart/merge") && r.ok());
    await page.getByRole("button", { name: "Create account", exact: true }).click();
    await merged;
    await expect(page).toHaveURL(/\/account\/verify-phone/, { timeout: 15_000 });
    const userId = findUserIdByPhone(toPlus92(localPhone));
    if (userId) userIds.push(userId);

    // Sign out: the bag must not stay on the device.
    await page.goto("/account");
    await page.waitForLoadState("networkidle");
    await visibleButton(page, "Sign out").click();
    await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
    await expect(bagButton).toHaveCount(0);

    // Sign in again with the number: the saved bag is back.
    await page.goto("/account/login");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Mobile (+92)" }).click();
    await page.locator("#signin-phone").fill(localPhone);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/account$/, { timeout: 15_000 });
    await page.goto("/cart");
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("main")).toContainText(item.product.name);
    await assertNoOverflow(page, "/cart");
    errors.assertClean();
  } finally {
    await ctx.close();
    cleanupDbRows({ userIds });
    await cleanupCatalogFixture(admin, bag);
    await admin.dispose();
  }
});

import { expect, test } from "@playwright/test";
import { ADMIN_STATE } from "./auth-state";
import {
  assertImagesLoaded,
  assertMinTapTarget,
  assertNoOverflow,
  attachErrorCollectors,
  randomPkPhone,
  toPlus92,
  uniqueSuffix,
  visibleButton,
} from "./helpers/assertions";
import {
  cleanupDbRows,
  clearRateLimits,
  findUserIdByEmail,
  readLatestWhatsAppOtp,
} from "./helpers/db";
import {
  apiJson,
  cleanupCatalogFixture,
  createEmptyCleanupBag,
  seedCatalogFixture,
  seedCoupon,
} from "./helpers/fixtures";

test.skip(
  !process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD,
  "ADMIN_EMAIL / ADMIN_PASSWORD not set in .env",
);

test.beforeEach(() => {
  clearRateLimits(["auth:%", "phone-otp%", "checkout%", "lookup%"]);
});

test.describe("Tier 4: Real-World Pakistani Shopper & Admin Journeys (375 / 768 / 1280)", () => {
  test("Journey 1: Pakistani shopper discovers via /shop & Quick View, inspects PDP, saves Wishlist, registers w/ WhatsApp OTP, checks out w/ coupon & saved address, downloads invoice", async ({
    browser,
    playwright,
  }, testInfo) => {
    test.setTimeout(150_000);
    const admin = await playwright.request.newContext({
      baseURL: testInfo.project.use.baseURL,
      storageState: ADMIN_STATE,
    });
    const bag = createEmptyCleanupBag();
    const orderNumbers: string[] = [];
    const userIds: string[] = [];
    const suffix = uniqueSuffix(testInfo.project.name);
    const email = `e2e.j1.${suffix}@zainwear.test`;
    const password = `Journey#${suffix}1`;
    const phone = randomPkPhone();
    const plus92Phone = toPlus92(phone);

    const ctx = await browser.newContext({ ...testInfo.project.use, storageState: undefined });
    const page = await ctx.newPage();
    const errors = attachErrorCollectors(page);
    const isBelowLg = (page.viewportSize()?.width ?? 1280) < 1024;

    try {
      const f = await seedCatalogFixture(admin, `j1-${suffix}`, {
        name: `Karachi Pro Tracksuit ${suffix}`,
        price: 499_900,
        salePrice: 399_900,
        withSizeAndColorVariants: true,
        primaryStock: 6,
        secondaryStock: 4,
        imageCount: 2,
      });
      bag.productIds.push(f.product.id);
      bag.categoryIds.push(f.categoryId);
      bag.brandIds.push(f.brandId);
      bag.tagIds.push(f.tagId);

      const couponCode = `J1SAVE${suffix.toUpperCase()}`.slice(0, 16);
      await seedCoupon(admin, { code: couponCode, type: "fixed", value: 50_000, isActive: true }, bag);

      // 1. Land on homepage -> navigate to /shop
      await page.goto("/");
      await page.waitForLoadState("networkidle");
      await assertNoOverflow(page, "J1 home");
      await assertImagesLoaded(page);

      await page.goto(`/shop?category=${f.categorySlug}`);
      await page.waitForLoadState("networkidle");
      await assertNoOverflow(page, "J1 /shop");

      // 2. Open Quick View on card -> jump to PDP
      const card = page.locator("article").filter({ hasText: f.product.name }).first();
      const qvBtn = card.getByRole("button", { name: `Quick view ${f.product.name}` });
      if (isBelowLg) {
        await assertMinTapTarget(qvBtn, 44);
      } else {
        await card.hover();
      }
      await qvBtn.click();
      await page.getByRole("dialog").getByRole("link", { name: /View full product details/i }).click();
      await expect(page).toHaveURL(new RegExp(`${f.product.slug}$`));
      await assertNoOverflow(page, "J1 PDP");
      await assertImagesLoaded(page);

      // 3. Save to guest wishlist on PDP
      const wishBtn = page.getByRole("button", { name: /Save to wishlist/i }).locator("visible=true").first();
      if (isBelowLg) await assertMinTapTarget(wishBtn, 44);
      await wishBtn.click();

      // 4. Register & verify WhatsApp OTP via SQLite jobs table
      await page.goto("/account?tab=signup");
      await page.waitForLoadState("networkidle");
      await page.getByLabel("Full name").fill("Bilal Raza");
      await page.getByLabel("Email address").fill(email);
      await page.getByLabel("Pakistani mobile number").fill(phone);
      await page.getByLabel("Password", { exact: true }).fill(password);
      await page.getByLabel("Confirm password").fill(password);
      const otpStart = Date.now() - 1000;
      await page.getByRole("button", { name: "Create account", exact: true }).click();
      await expect(page).toHaveURL(/\/account\/verify-phone/, { timeout: 15_000 });
      await page.waitForLoadState("networkidle");
      const userId = findUserIdByEmail(email);
      if (userId) userIds.push(userId);

      // Only trigger phone-entry send step if auto-send did not already advance to OTP entry
      const verifyNowBtn = page.getByRole("button", { name: "Verify on WhatsApp" });
      if (await verifyNowBtn.isVisible()) {
        await verifyNowBtn.click();
      }
      const otp = await readLatestWhatsAppOtp(plus92Phone, 10_000, otpStart);
      await expect(page.getByLabel("Verification code digit 1")).toBeVisible();
      for (let i = 0; i < 6; i++) {
        await page.getByLabel(`Verification code digit ${i + 1}`).fill(otp[i]!);
      }
      await page.getByRole("button", { name: "Verify number" }).click();
      await expect(page).toHaveURL(/\/account$/, { timeout: 15_000 });

      // 5. Add saved address in Karachi
      await page.goto("/account/addresses");
      await page.waitForLoadState("networkidle");
      await page.getByRole("button", { name: "Add address" }).first().click();
      await page.getByLabel(/Label/).fill("Home");
      await page.getByLabel("Recipient name").fill("Bilal Raza");
      await page.getByLabel("Mobile number").fill(phone);
      await page.getByRole("combobox", { name: "City" }).click();
      await page.getByRole("option", { name: "Karachi", exact: true }).click();
      await page.getByLabel("Full address").fill("House 77, Street 9, Gulshan-e-Iqbal, Karachi");
      await page.getByLabel("Use as default delivery address").check();
      await page.getByRole("button", { name: "Save address" }).click();
      await expect(page.getByText("Address saved.")).toBeVisible();

      // 6. Move merged wishlist item to bag -> apply coupon on /checkout -> place COD order
      await page.goto("/account/wishlist");
      await page.waitForLoadState("networkidle");
      await expect(page.getByText(f.product.name)).toBeVisible();
      await visibleButton(page, "Move to bag").click();
      await expect(page.getByTestId("cart-drawer")).toBeVisible();

      await page.goto("/checkout");
      await page.waitForLoadState("networkidle");
      // Below lg the summary (with the promo code field) starts collapsed.
      if ((page.viewportSize()?.width ?? 1280) < 1024) {
        await page.getByRole("button", { name: /Show order summary/i }).click();
      }
      await page
        .getByLabel("Promo code")
        .or(page.getByPlaceholder("Enter coupon code"))
        .first()
        .fill(couponCode);
      await page.getByRole("button", { name: "Apply", exact: true }).click();
      await expect(page.getByTestId("checkout-total")).toHaveText("Rs. 3,499");

      await visibleButton(page, "Place order").click();
      await expect(page).toHaveURL(/\/order-received\/\d+/, { timeout: 15_000 });
      const orderNumber = (await page.getByTestId("order-number").innerText()).trim();
      orderNumbers.push(orderNumber);

      // 7. View in /account/orders -> order detail -> PDF invoice
      await page.goto("/account/orders");
      await page.waitForLoadState("networkidle");
      const orderLink = page
        .locator(`a[href="/orders/${encodeURIComponent(orderNumber)}"]`)
        .locator("visible=true")
        .first();
      await expect(orderLink).toBeVisible();
      await orderLink.click();
      await expect(page).toHaveURL(new RegExp(`/orders/${orderNumber}$`));
      const invoiceHref = await page.getByRole("link", { name: "Download invoice" }).getAttribute("href");
      const pdf = await page.request.get(invoiceHref!);
      expect(pdf.status()).toBe(200);
      expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");

      await assertNoOverflow(page, "J1 /orders/[number]");
      errors.assertClean();
    } finally {
      await ctx.close();
      cleanupDbRows({ orderNumbers, couponIds: bag.couponIds, userIds });
      bag.couponIds = [];
      await cleanupCatalogFixture(admin, bag);
      await admin.dispose();
    }
  });

  test("Journey 2: Admin fulfills customer order end-to-end & verifies CRM lifetime KPIs", async ({
    browser,
    playwright,
  }, testInfo) => {
    test.setTimeout(120_000);
    const adminCtx = await playwright.request.newContext({
      baseURL: testInfo.project.use.baseURL,
      storageState: ADMIN_STATE,
    });
    const guestCtx = await playwright.request.newContext({ baseURL: testInfo.project.use.baseURL });
    const bag = createEmptyCleanupBag();
    const orderNumbers: string[] = [];
    const userIds: string[] = [];
    const suffix = uniqueSuffix(testInfo.project.name);
    const email = `e2e.j2.${suffix}@zainwear.test`;
    const password = `AdminJ2#${suffix}1`;
    const phone = randomPkPhone();

    const authPageCtx = await browser.newContext({
      ...testInfo.project.use,
      storageState: ADMIN_STATE,
    });
    const adminPage = await authPageCtx.newPage();
    const errors = attachErrorCollectors(adminPage);

    try {
      const f = await seedCatalogFixture(adminCtx, `j2-${suffix}`, {
        price: 450_000,
        primaryStock: 5,
        imageCount: 2,
      });
      bag.productIds.push(f.product.id);
      bag.categoryIds.push(f.categoryId);
      bag.brandIds.push(f.brandId);
      bag.tagIds.push(f.tagId);

      // Customer registers & places COD order
      const signUp = await guestCtx.post("/api/auth/sign-up/email", {
        data: { name: `J2 Buyer ${suffix}`, email, password, phoneNumber: phone },
        headers: { Origin: "http://localhost:3000" },
      });
      expect(signUp.ok()).toBe(true);
      const userId = findUserIdByEmail(email);
      if (userId) userIds.push(userId);

      const { cities } = await apiJson<{ cities: Array<{ id: number; name: string; isActive: boolean; codEnabled: boolean }> }>(
        adminCtx,
        "GET",
        "/api/admin/cities",
      );
      const lahore = cities.find((c) => c.name === "Lahore" && c.isActive && c.codEnabled)!;

      const orderRes = await apiJson<{ orderNumber: string }>(guestCtx, "POST", "/api/checkout/orders", {
        idempotencyKey: `e2e-j2-${suffix}-${Date.now()}`,
        items: [{ variantId: f.product.variants[0]!.id, quantity: 1 }],
        customerName: `J2 Buyer ${suffix}`,
        phone,
        cityId: lahore.id,
        addressLine: "House 41, Cavalry Ground, Lahore",
        paymentMethod: "cod",
      });
      orderNumbers.push(orderRes.orderNumber);

      // Admin fulfills order -> Delivered -> inspects Customer CRM
      await adminPage.goto(`/admin/orders/pending?q=${encodeURIComponent(orderRes.orderNumber)}`);
      await adminPage.waitForLoadState("networkidle");
      await assertNoOverflow(adminPage, "J2 /admin/orders/pending");
      await adminPage
        .getByRole("link", { name: new RegExp(orderRes.orderNumber) })
        .locator("visible=true")
        .first()
        .click();
      await expect(adminPage).toHaveURL(/\/admin\/orders\/\d+$/);

      await adminPage.getByRole("button", { name: "Confirm", exact: true }).first().click();
      const dialog = adminPage.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await dialog.getByRole("radio", { name: "WhatsApp" }).click();
      await dialog.getByRole("button", { name: /Confirm order/i }).click();
      await expect(adminPage.getByRole("button", { name: "Confirm", exact: true })).toHaveCount(0);

      for (const label of ["Mark as Packed", "Mark as Shipped", "Mark as Delivered"]) {
        await adminPage.getByRole("button", { name: label }).click();
        const statusDialog = adminPage.getByRole("alertdialog");
        await expect(statusDialog).toBeVisible();
        await statusDialog.getByRole("button", { name: label, exact: true }).click();
        await expect(statusDialog).toBeHidden();
      }

      await adminPage.goto(`/admin/customers/${userId}`);
      await adminPage.waitForLoadState("networkidle");
      await expect(
        adminPage.getByText(new RegExp(orderRes.orderNumber)).locator("visible=true").first(),
      ).toBeVisible();
      await expect(
        adminPage.getByText(/Rs\. 4,500|PKR 4,500/).locator("visible=true").first(),
      ).toBeVisible();
      await assertNoOverflow(adminPage, "J2 /admin/customers/[id]");
      errors.assertClean();
    } finally {
      await authPageCtx.close();
      await guestCtx.dispose();
      cleanupDbRows({ orderNumbers, userIds });
      await cleanupCatalogFixture(adminCtx, bag);
      await adminCtx.dispose();
    }
  });
});

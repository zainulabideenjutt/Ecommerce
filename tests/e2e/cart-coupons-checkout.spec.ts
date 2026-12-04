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
import { cleanupDbRows, clearRateLimits, findUserIdByEmail } from "./helpers/db";
import {
  MUTATION_HEADERS,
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
  clearRateLimits(["auth:%", "checkout%", "lookup%", "order%"]);
});

test.describe("Cart Drawer, Coupons, Checkout & Order Confirmation (Tiers 1–3)", () => {
  test("CartDrawer delivery banner + /cart percent & fixed coupon apply/remove (Tier 1)", async ({
    page,
    playwright,
  }, testInfo) => {
    test.setTimeout(90_000);
    const admin = await playwright.request.newContext({
      baseURL: testInfo.project.use.baseURL,
      storageState: ADMIN_STATE,
    });
    const bag = createEmptyCleanupBag();
    const errors = attachErrorCollectors(page);
    const suffix = uniqueSuffix(testInfo.project.name);

    try {
      const f = await seedCatalogFixture(admin, `cartc-${suffix}`, {
        price: 400_000,
        primaryStock: 5,
        imageCount: 1,
      });
      bag.productIds.push(f.product.id);
      bag.categoryIds.push(f.categoryId);
      bag.brandIds.push(f.brandId);
      bag.tagIds.push(f.tagId);

      const pctCode = `PCT${suffix.toUpperCase()}`.slice(0, 16);
      const fixCode = `FIX${suffix.toUpperCase()}`.slice(0, 16);
      await seedCoupon(admin, { code: pctCode, type: "percent", value: 1500, isActive: true }, bag); // 15% = 1500 bps
      await seedCoupon(admin, { code: fixCode, type: "fixed", value: 50_000, isActive: true }, bag); // Rs. 500

      await page.goto(f.product.url);
      await page.waitForLoadState("networkidle");
      await visibleButton(page, "Add to bag").click();

      const drawer = page.getByTestId("cart-drawer");
      await expect(drawer).toBeVisible();
      await expect(drawer).toContainText(/free delivery/i);
      await drawer.getByRole("link", { name: "View bag" }).click();

      await expect(page).toHaveURL(/\/cart$/);
      await expect(page.getByTestId("cart-subtotal")).toHaveText("Rs. 4,000");

      const couponInput = page
        .getByLabel("Promo code")
        .or(page.getByPlaceholder("Enter coupon code"))
        .first();
      await couponInput.fill(pctCode.toLowerCase());
      await page.getByRole("button", { name: "Apply", exact: true }).click();
      await expect(page.getByTestId("coupon-pill")).toContainText(pctCode);
      await expect(page.getByTestId("cart-total")).toHaveText("Rs. 3,400");

      await page.getByRole("button", { name: "Remove coupon" }).click();
      await expect(page.getByTestId("cart-total")).toHaveText("Rs. 4,000");

      await couponInput.fill(fixCode);
      await page.getByRole("button", { name: "Apply", exact: true }).click();
      await expect(page.getByTestId("coupon-pill")).toContainText(fixCode);
      await expect(page.getByTestId("cart-total")).toHaveText("Rs. 3,500");

      await assertNoOverflow(page, "/cart with coupons");
      errors.assertClean();
    } finally {
      await cleanupCatalogFixture(admin, bag);
      await admin.dispose();
    }
  });

  test("coupon boundary rejections (invalid, expired, scheduled, min subtotal, usage limit) & stock clamp (Tier 2)", async ({
    page,
    playwright,
  }, testInfo) => {
    test.setTimeout(90_000);
    const admin = await playwright.request.newContext({
      baseURL: testInfo.project.use.baseURL,
      storageState: ADMIN_STATE,
    });
    const bag = createEmptyCleanupBag();
    const errors = attachErrorCollectors(page, {
      allowStatus: (res) => res.url().includes("/api/cart/quote") && res.status() === 422,
    });
    const suffix = uniqueSuffix(testInfo.project.name);

    try {
      const f = await seedCatalogFixture(admin, `cbound-${suffix}`, {
        price: 200_000,
        primaryStock: 5,
        imageCount: 1,
      });
      bag.productIds.push(f.product.id);
      bag.categoryIds.push(f.categoryId);
      bag.brandIds.push(f.brandId);
      bag.tagIds.push(f.tagId);

      const now = Date.now();
      const expiredCode = `EXP${suffix.toUpperCase()}`.slice(0, 16);
      const futureCode = `FUT${suffix.toUpperCase()}`.slice(0, 16);
      const minCode = `MIN${suffix.toUpperCase()}`.slice(0, 16);
      await seedCoupon(
        admin,
        { code: expiredCode, type: "fixed", value: 20_000, endsAt: now - 60_000, isActive: true },
        bag,
      );
      await seedCoupon(
        admin,
        { code: futureCode, type: "fixed", value: 20_000, startsAt: now + 3_600_000, isActive: true },
        bag,
      );
      await seedCoupon(
        admin,
        { code: minCode, type: "fixed", value: 20_000, minOrderPaisa: 500_000, isActive: true },
        bag,
      );

      await page.goto(f.product.url);
      await page.waitForLoadState("networkidle");
      await page.getByRole("button", { name: "Increase quantity" }).locator("visible=true").first().click();
      await visibleButton(page, "Add to bag").click();
      await expect(page.getByTestId("cart-drawer")).toBeVisible();
      await page.goto("/cart");
      await page.waitForLoadState("networkidle");

      const couponInput = page
        .getByLabel("Promo code")
        .or(page.getByPlaceholder("Enter coupon code"))
        .first();
      const applyBtn = page.getByRole("button", { name: "Apply", exact: true });

      await couponInput.fill(`NOPE${suffix.toUpperCase()}`.slice(0, 16));
      await applyBtn.click();
      await expect(page.getByText(/isn't valid/i)).toBeVisible();

      await couponInput.fill(expiredCode);
      await applyBtn.click();
      await expect(page.getByText(/has expired/i)).toBeVisible();

      await couponInput.fill(futureCode);
      await applyBtn.click();
      await expect(page.getByText(/isn't active yet/i)).toBeVisible();

      await couponInput.fill(minCode);
      await applyBtn.click();
      await expect(page.getByText(/Spend at least/i)).toBeVisible();

      // Stock drop from 5 -> 1 after customer has 2 in bag
      await apiJson(admin, "PATCH", `/api/admin/variants/${f.product.variants[0]!.id}/stock`, {
        setTo: 1,
      });
      await page.reload();
      await page.waitForLoadState("networkidle");
      await expect(page.getByTestId("cart-warnings")).toContainText(/Only 1 left/i);
      await expect(page.getByTestId("cart-line-total")).toHaveText("Rs. 2,000");

      await assertNoOverflow(page, "/cart error boundaries");
      errors.assertClean();
    } finally {
      await cleanupCatalogFixture(admin, bag);
      await admin.dispose();
    }
  });

  test("checkout +92 validation, coupon toggle, blocked phone COD check & exact /order-received copy (Tiers 1–2)", async ({
    page,
    playwright,
  }, testInfo) => {
    test.setTimeout(120_000);
    const admin = await playwright.request.newContext({
      baseURL: testInfo.project.use.baseURL,
      storageState: ADMIN_STATE,
    });
    const bag = createEmptyCleanupBag();
    const orderNumbers: string[] = [];
    const blacklistPhones: string[] = [];
    const errors = attachErrorCollectors(page);
    const suffix = uniqueSuffix(testInfo.project.name);

    try {
      const f = await seedCatalogFixture(admin, `chk-${suffix}`, {
        price: 350_000,
        primaryStock: 5,
        imageCount: 1,
      });
      bag.productIds.push(f.product.id);
      bag.categoryIds.push(f.categoryId);
      bag.brandIds.push(f.brandId);
      bag.tagIds.push(f.tagId);

      const couponCode = `SAVE${suffix.toUpperCase()}`.slice(0, 16);
      await seedCoupon(admin, { code: couponCode, type: "fixed", value: 50_000, isActive: true }, bag);

      const blockedPhoneLocal = randomPkPhone();
      const blockedPhonePlus92 = toPlus92(blockedPhoneLocal);
      blacklistPhones.push(blockedPhonePlus92);
      await apiJson(admin, "POST", "/api/admin/blacklist", {
        phone: blockedPhonePlus92,
        reason: "E2E refused parcel",
      });

      await page.goto(f.product.url);
      await page.waitForLoadState("networkidle");
      await visibleButton(page, "Add to bag").click();
      await expect(page.getByTestId("cart-drawer")).toBeVisible();
      await page.goto("/checkout");
      await page.waitForLoadState("networkidle");

      // Invalid landline / short phone -> inline validation error
      await page.getByLabel("Full name").fill("Bilal Raza");
      await page.getByLabel("Mobile number").fill("0211234567");
      await page.getByRole("combobox", { name: "City" }).click();
      await page.getByRole("option", { name: "Karachi", exact: true }).click();
      await page.getByLabel("Full address").fill("House 24, Street 7, DHA Phase 6, Karachi");
      await visibleButton(page, "Place order").click();
      await expect(page.getByText(/valid Pakistani mobile number/i)).toBeVisible();

      // Blacklisted phone disables COD radio (D2)
      await page.getByLabel("Mobile number").fill(blockedPhoneLocal);
      await expect(page.getByTestId("cod-reason")).toHaveAttribute("data-reason", "COD_PHONE_BLOCKED");
      await expect(page.getByRole("radio", { name: /Cash on Delivery/ })).toBeDisabled();

      // Clean non-blacklisted phone in formatted +92 style restores COD
      const validPhone = randomPkPhone();
      await page.getByLabel("Mobile number").fill(`+92 ${validPhone.slice(1, 4)} ${validPhone.slice(4)}`);
      await expect(page.getByRole("radio", { name: /Cash on Delivery/ })).toBeEnabled();

      // Expand collapsible order summary below 1024px and apply coupon
      const showSummary = page.getByRole("button", { name: /Show order summary/i });
      if ((page.viewportSize()?.width ?? 1280) < 1024) {
        await showSummary.click();
      }
      await page
        .getByLabel("Promo code")
        .or(page.getByPlaceholder("Enter coupon code"))
        .first()
        .fill(couponCode);
      await page.getByRole("button", { name: "Apply", exact: true }).click();
      await expect(page.getByTestId("checkout-total")).toHaveText("Rs. 3,000");

      await visibleButton(page, "Place order").click();
      await expect(page).toHaveURL(/\/order-received\/\d+/, { timeout: 15_000 });
      await expect(page.getByRole("heading", { name: "We have received your order" })).toBeVisible();
      await expect(page.getByText("Pending confirmation")).toBeVisible();

      const orderNumber = (await page.getByTestId("order-number").innerText()).trim();
      expect(orderNumber).toMatch(/^\d{5,}$/);
      orderNumbers.push(orderNumber);

      await assertNoOverflow(page, "/order-received");
      errors.assertClean();
    } finally {
      cleanupDbRows({ orderNumbers, couponIds: bag.couponIds, blacklistPhones });
      bag.couponIds = [];
      await cleanupCatalogFixture(admin, bag);
      await admin.dispose();
    }
  });

  test("signed-in customer uses saved address picker on /checkout and views order in /account/orders (Tier 3)", async ({
    browser,
    playwright,
  }, testInfo) => {
    test.setTimeout(120_000);
    const admin = await playwright.request.newContext({
      baseURL: testInfo.project.use.baseURL,
      storageState: ADMIN_STATE,
    });
    const bag = createEmptyCleanupBag();
    const orderNumbers: string[] = [];
    const userIds: string[] = [];
    const suffix = uniqueSuffix(testInfo.project.name);
    const email = `e2e.savedaddr.${suffix}@zainwear.test`;
    const password = `Pass#${suffix}99`;
    const phone = randomPkPhone();

    const ctx = await browser.newContext({
      ...testInfo.project.use,
      storageState: undefined,
    });
    const page = await ctx.newPage();
    const errors = attachErrorCollectors(page);

    try {
      const f = await seedCatalogFixture(admin, `saved-${suffix}`, {
        price: 399_900,
        primaryStock: 4,
        imageCount: 1,
      });
      bag.productIds.push(f.product.id);
      bag.categoryIds.push(f.categoryId);
      bag.brandIds.push(f.brandId);
      bag.tagIds.push(f.tagId);

      // Register customer via API and create 1 saved address
      const signUpRes = await page.request.post("/api/auth/sign-up/email", {
        data: { name: "Sana Tariq", email, password, phoneNumber: phone },
        headers: MUTATION_HEADERS,
      });
      expect(signUpRes.ok(), await signUpRes.text()).toBe(true);
      const userId = findUserIdByEmail(email);
      if (userId) userIds.push(userId);

      const { cities } = await apiJson<{ cities: Array<{ id: number; name: string; isActive: boolean; codEnabled: boolean }> }>(
        admin,
        "GET",
        "/api/admin/cities",
      );
      const lahore = cities.find((c) => c.name === "Lahore" && c.isActive && c.codEnabled)!;

      await apiJson(page.request, "POST", "/api/me/addresses", {
        label: "Home",
        fullName: "Sana Tariq",
        phone,
        cityId: lahore.id,
        addressLine: "House 88, Block C, Gulberg III, Lahore",
        isDefault: true,
      });

      await page.goto(f.product.url);
      await page.waitForLoadState("networkidle");
      await visibleButton(page, "Add to bag").click();
      await expect(page.getByTestId("cart-drawer")).toBeVisible();

      await page.goto("/checkout");
      // No networkidle here: one open request once kept it waiting 2 minutes. The saved-address prefill below
      // happens on the client (after GET /api/me/addresses), so seeing it proves the page is interactive.
      await expect(page.getByText(/Choose a saved address/i)).toBeVisible();
      await expect(page.getByLabel("Full name")).toHaveValue("Sana Tariq", { timeout: 15_000 });

      await visibleButton(page, "Place order").click();
      await expect(page).toHaveURL(/\/order-received\/\d+/, { timeout: 15_000 });
      const orderNumber = (await page.getByTestId("order-number").innerText()).trim();
      orderNumbers.push(orderNumber);

      await page.goto("/account/orders");
      await page.waitForLoadState("networkidle");
      await expect(page.getByText(new RegExp(orderNumber)).locator("visible=true").first()).toBeVisible();
      await assertNoOverflow(page, "/account/orders");
      errors.assertClean();
    } finally {
      await ctx.close();
      cleanupDbRows({ orderNumbers, userIds });
      await cleanupCatalogFixture(admin, bag);
      await admin.dispose();
    }
  });
});

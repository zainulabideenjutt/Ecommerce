import { expect, test } from "@playwright/test";
import { formatPkMobile } from "../../shared/phone";
import { ADMIN_STATE } from "./auth-state";
import {
  assertNoOverflow,
  attachErrorCollectors,
  randomPkPhone,
  toPlus92,
  uniqueSuffix,
} from "./helpers/assertions";
import { cleanupDbRows, clearRateLimits, findUserIdByEmail } from "./helpers/db";
import {
  MUTATION_HEADERS,
  apiJson,
  cleanupCatalogFixture,
  createEmptyCleanupBag,
  seedCatalogFixture,
} from "./helpers/fixtures";

test.skip(
  !process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD,
  "ADMIN_EMAIL / ADMIN_PASSWORD not set in .env",
);

test.beforeEach(() => {
  clearRateLimits(["auth:%", "checkout%", "lookup%"]);
});

test.describe("Admin Dashboard, Products, Orders, Customers CRM, Coupons & Staff RBAC (Tiers 1–4)", () => {
  test.use({ storageState: ADMIN_STATE });

  test("admin dashboard, dedicated /products/new & /[id], Popover stock adjust & status-gated order lifecycle (Tiers 1–2)", async ({
    page,
    playwright,
  }, testInfo) => {
    test.setTimeout(120_000);
    const admin = page.request;
    const guest = await playwright.request.newContext({ baseURL: testInfo.project.use.baseURL });
    const bag = createEmptyCleanupBag();
    const orderNumbers: string[] = [];
    const errors = attachErrorCollectors(page);
    const suffix = uniqueSuffix(testInfo.project.name);

    try {
      // 1. Dashboard KPIs & chart
      await page.goto("/admin");
      await page.waitForLoadState("networkidle");
      await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
      await expect(page.getByTestId("dashboard-sales-today")).toBeVisible();
      await expect(page.getByTestId("dashboard-chart")).toBeVisible();
      await assertNoOverflow(page, "/admin");

      // 2. Products list -> dedicated /new page (no form modal) -> Popover stock adjust
      await page.goto("/admin/products");
      await page.waitForLoadState("networkidle");
      await assertNoOverflow(page, "/admin/products");
      await page.getByRole("link", { name: "Add product" }).click();
      await expect(page).toHaveURL(/\/admin\/products\/new$/);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(page.getByRole("link", { name: "Back to products" })).toBeVisible();
      // D8 compliance on product editor: JazzCash/Easypaisa copy, zero "card"
      await expect(page.locator("body")).not.toContainText(/\bcredit card\b|\bdebit card\b/i);

      const f = await seedCatalogFixture(admin, `adm-${suffix}`, {
        price: 399_900,
        primaryStock: 5,
        imageCount: 1,
      });
      bag.productIds.push(f.product.id);
      bag.categoryIds.push(f.categoryId);
      bag.brandIds.push(f.brandId);
      bag.tagIds.push(f.tagId);

      // Search product in /admin/products and adjust stock via inline Popover
      await page.goto("/admin/products");
      await page.waitForLoadState("networkidle");
      const searchInput = page.getByPlaceholder(/Search/i).first();
      await searchInput.fill(f.product.name);
      await searchInput.press("Enter");
      await page.waitForLoadState("networkidle");
      await expect(page.getByText(f.product.name).locator("visible=true").first()).toBeVisible();

      const quickEditTrigger = page
        .getByRole("button", { name: `Quick edit ${f.product.name}` })
        .locator("visible=true")
        .first();
      await expect(quickEditTrigger).toBeVisible();
      await quickEditTrigger.click();
      const stockInput = page.getByLabel(/Set (?:variant )?stock/i);
      await expect(stockInput).toBeVisible();
      await stockInput.fill("7");
      await page.getByRole("button", { name: "Save changes" }).click();
      await expect(page.getByText(`${f.product.name} updated`)).toBeVisible();
      await expect(page.getByRole("button", { name: "Save changes" })).toHaveCount(0);

      // 3. Place COD order as guest and verify status-gated order transitions
      const { cities } = await apiJson<{ cities: Array<{ id: number; name: string; isActive: boolean; codEnabled: boolean }> }>(
        admin,
        "GET",
        "/api/admin/cities",
      );
      const lahore = cities.find((c) => c.name === "Lahore" && c.isActive && c.codEnabled)!;

      const orderRes = await apiJson<{ orderNumber: string }>(guest, "POST", "/api/checkout/orders", {
        idempotencyKey: `e2e-adm-${suffix}-${Date.now()}`,
        items: [{ variantId: f.product.variants[0]!.id, quantity: 1 }],
        customerName: "Usman Ghani",
        phone: randomPkPhone(),
        cityId: lahore.id,
        addressLine: "House 19, Sector G-9/1, Islamabad",
        paymentMethod: "cod",
      });
      orderNumbers.push(orderRes.orderNumber);

      await page.goto(`/admin/orders/pending?q=${encodeURIComponent(orderRes.orderNumber)}`);
      await page.waitForLoadState("networkidle");
      await expect(page.getByText(orderRes.orderNumber).locator("visible=true").first()).toBeVisible();
      await assertNoOverflow(page, "/admin/orders/pending");

      await page.getByRole("link", { name: new RegExp(orderRes.orderNumber) }).locator("visible=true").first().click();
      await expect(page).toHaveURL(/\/admin\/orders\/\d+$/);

      // Pending -> Confirm (with mandatory Reached by radio) -> Packed -> Shipped -> Delivered (COD marks Paid)
      await page.getByRole("button", { name: "Confirm", exact: true }).first().click();
      const confirmDialog = page.getByRole("dialog");
      await expect(confirmDialog).toBeVisible();
      await confirmDialog.getByRole("radio", { name: "WhatsApp" }).click();
      await confirmDialog.getByRole("button", { name: /Confirm order/i }).click();
      await expect(page.getByRole("button", { name: "Confirm", exact: true })).toHaveCount(0);

      for (const actionLabel of ["Mark as Packed", "Mark as Shipped", "Mark as Delivered"]) {
        const btn = page.getByRole("button", { name: actionLabel });
        await expect(btn).toBeVisible();
        await btn.click();
        const statusDialog = page.getByRole("alertdialog");
        await expect(statusDialog).toBeVisible();
        await statusDialog.getByRole("button", { name: actionLabel, exact: true }).click();
        await expect(statusDialog).toBeHidden();
      }
      await expect(page.getByTestId("payment-status")).toContainText(/Paid/i);
      await assertNoOverflow(page, "/admin/orders/[id]");
      errors.assertClean();
    } finally {
      await guest.dispose();
      cleanupDbRows({ orderNumbers });
      await cleanupCatalogFixture(admin, bag);
    }
  });

  test("admin customers CRM search, segments, COD block -> blacklist/checkout & account ban -> login blocked (Tiers 1–3)", async ({
    page,
    browser,
    playwright,
  }, testInfo) => {
    test.setTimeout(120_000);
    const admin = page.request;
    const custCtx = await browser.newContext({ ...testInfo.project.use, storageState: undefined });
    const custPage = await custCtx.newPage();
    const bag = createEmptyCleanupBag();
    const orderNumbers: string[] = [];
    const userIds: string[] = [];
    const blacklistPhones: string[] = [];
    const suffix = uniqueSuffix(testInfo.project.name);
    const email = `e2e.crm.${suffix}@zainwear.test`;
    const password = `CrmPass#${suffix}1`;
    const phone = randomPkPhone();
    const plus92Phone = toPlus92(phone);
    const errors = attachErrorCollectors(page);

    try {
      const f = await seedCatalogFixture(admin, `crm-${suffix}`, {
        price: 350_000,
        primaryStock: 4,
        imageCount: 1,
      });
      bag.productIds.push(f.product.id);
      bag.categoryIds.push(f.categoryId);
      bag.brandIds.push(f.brandId);
      bag.tagIds.push(f.tagId);

      // Register customer and place 1 order
      const signUp = await custPage.request.post("/api/auth/sign-up/email", {
        data: { name: `Kamran ${suffix}`, email, password, phoneNumber: phone },
        headers: MUTATION_HEADERS,
      });
      expect(signUp.ok()).toBe(true);
      const userId = findUserIdByEmail(email);
      if (userId) userIds.push(userId);

      const { cities } = await apiJson<{ cities: Array<{ id: number; name: string; isActive: boolean; codEnabled: boolean }> }>(
        admin,
        "GET",
        "/api/admin/cities",
      );
      const karachi = cities.find((c) => c.name === "Karachi" && c.isActive && c.codEnabled)!;

      const orderRes = await apiJson<{ orderNumber: string }>(custPage.request, "POST", "/api/checkout/orders", {
        idempotencyKey: `e2e-crm-${suffix}-${Date.now()}`,
        items: [{ variantId: f.product.variants[0]!.id, quantity: 1 }],
        customerName: `Kamran ${suffix}`,
        phone,
        cityId: karachi.id,
        addressLine: "Flat 4, Clifton Block 2, Karachi",
        paymentMethod: "cod",
      });
      orderNumbers.push(orderRes.orderNumber);

      // Admin searches customer CRM & switches segments
      await page.goto("/admin/customers");
      await page.waitForLoadState("networkidle");
      await expect(page.getByRole("heading", { level: 1, name: "Customers" })).toBeVisible();
      await assertNoOverflow(page, "/admin/customers");

      for (const tabLabel of ["Repeat buyers", "COD blocked", "Blocked accounts", "All"]) {
        const segLink = page.getByRole("link", { name: tabLabel, exact: true });
        await expect(segLink).toBeVisible();
        await segLink.click();
        await page.waitForLoadState("networkidle");
      }

      const custSearch = page.getByPlaceholder("Search name, email, or +92 mobile");
      await custSearch.fill(email);
      await custSearch.press("Enter");
      await page.waitForLoadState("networkidle");
      const rowLink = page.getByRole("link", { name: new RegExp(`Kamran ${suffix}`) }).locator("visible=true").first();
      await expect(rowLink).toBeVisible();
      await rowLink.click();

      await expect(page).toHaveURL(/\/admin\/customers\/.+/);
      await expect(page.getByRole("link", { name: "Back to customers" })).toBeVisible();
      await expect(page.getByText(new RegExp(orderRes.orderNumber)).locator("visible=true").first()).toBeVisible();

      // Block COD for this phone -> synced to blacklist & checkout
      blacklistPhones.push(plus92Phone);
      const codSwitch = page.getByRole("switch", { name: /Block COD for this phone/i });
      await expect(async () => {
        if ((await codSwitch.getAttribute("aria-checked")) !== "true") await codSwitch.click();
        await expect(codSwitch).toHaveAttribute("aria-checked", "true", { timeout: 1000 });
      }).toPass();
      await page.getByRole("button", { name: "Save COD setting" }).click();
      await expect(page.getByText("COD setting saved.")).toBeVisible();

      await page.goto("/admin/blacklist");
      await page.waitForLoadState("networkidle");
      await expect(page.getByText(formatPkMobile(plus92Phone)).locator("visible=true").first()).toBeVisible();

      // Ban customer account -> customer login blocked
      await page.goto(`/admin/customers/${userId}`);
      await page.waitForLoadState("networkidle");
      await page.getByRole("button", { name: "Block customer account" }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Block account" }).click();
      await expect(page.getByTestId("customer-banned")).toBeVisible();

      const freshGuest = await playwright.request.newContext({ baseURL: testInfo.project.use.baseURL });
      try {
        const bannedSignIn = await freshGuest.post("/api/auth/sign-in/email", {
          data: { email, password },
          headers: MUTATION_HEADERS,
        });
        expect(bannedSignIn.status()).toBe(403);
      } finally {
        await freshGuest.dispose();
      }

      await assertNoOverflow(page, "/admin/customers/[id]");
      errors.assertClean();
    } finally {
      await custCtx.close();
      cleanupDbRows({ orderNumbers, userIds, blacklistPhones });
      await cleanupCatalogFixture(admin, bag);
    }
  });

  test("admin coupons CRUD (/new, /[id], %<->bps), validation boundaries & COUPON_IN_USE delete guard (Tiers 1–2)", async ({
    page,
    playwright,
  }, testInfo) => {
    test.setTimeout(120_000);
    const admin = page.request;
    const guest = await playwright.request.newContext({ baseURL: testInfo.project.use.baseURL });
    const bag = createEmptyCleanupBag();
    const orderNumbers: string[] = [];
    const couponIds: number[] = [];
    const suffix = uniqueSuffix(testInfo.project.name);
    const pctCode = `ADM${suffix.toUpperCase()}`.slice(0, 16);
    const errors = attachErrorCollectors(page, {
      allowStatus: (res) => res.url().includes("/api/admin/coupons") && [409, 422].includes(res.status()),
    });

    try {
      await page.goto("/admin/coupons");
      await page.waitForLoadState("networkidle");
      await expect(page.getByRole("heading", { level: 1, name: "Coupons" })).toBeVisible();
      await assertNoOverflow(page, "/admin/coupons");

      await page.getByRole("link", { name: "Add coupon" }).locator("visible=true").first().click();
      await expect(page).toHaveURL(/\/admin\/coupons\/new$/);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(page.getByRole("link", { name: "Back to coupons" })).toBeVisible();

      // Tier 2 boundary: >100% rejected
      await page.getByLabel("Coupon code").fill(pctCode);
      await page.getByLabel(/Discount percentage/i).fill("120");
      await page.getByRole("button", { name: "Create coupon" }).click();
      await expect(page.getByText(/between 0\.01 and 100|100%|exceed/i).first()).toBeVisible();

      // Valid 15% coupon -> redirects to /admin/coupons list -> open /[id] -> verify stored as 1500 bps
      await page.getByLabel(/Discount percentage/i).fill("15");
      await page.getByRole("button", { name: "Create coupon" }).click();
      await expect(page).toHaveURL(/\/admin\/coupons$/, { timeout: 15_000 });
      await page.waitForLoadState("networkidle");

      const createdCouponLink = page
        .getByRole("link", { name: new RegExp(pctCode) })
        .locator("visible=true")
        .first();
      await expect(createdCouponLink).toBeVisible();
      await createdCouponLink.click();
      await expect(page).toHaveURL(/\/admin\/coupons\/\d+$/, { timeout: 15_000 });
      const createdId = Number(page.url().split("/").pop());
      expect(Number.isInteger(createdId) && createdId > 0).toBe(true);
      couponIds.push(createdId);

      const stored = await apiJson<{ value: number; type: string }>(
        admin,
        "GET",
        `/api/admin/coupons/${createdId}`,
      );
      expect(stored.type).toBe("percent");
      expect(stored.value).toBe(1500);

      // Edit coupon min order & save
      await page.getByLabel("Minimum order subtotal (Rs.)").fill("1000");
      await page.getByRole("button", { name: "Save coupon" }).click();
      await expect(page.getByText("Coupon saved.")).toBeVisible();

      // Redeem coupon on a real order -> COUPON_IN_USE blocks deletion
      const f = await seedCatalogFixture(admin, `cpn-${suffix}`, {
        price: 300_000,
        primaryStock: 3,
        imageCount: 1,
      });
      bag.productIds.push(f.product.id);
      bag.categoryIds.push(f.categoryId);
      bag.brandIds.push(f.brandId);
      bag.tagIds.push(f.tagId);

      const { cities } = await apiJson<{ cities: Array<{ id: number; name: string; isActive: boolean; codEnabled: boolean }> }>(
        admin,
        "GET",
        "/api/admin/cities",
      );
      const lahore = cities.find((c) => c.name === "Lahore" && c.isActive && c.codEnabled)!;
      const orderRes = await apiJson<{ orderNumber: string }>(guest, "POST", "/api/checkout/orders", {
        idempotencyKey: `e2e-cpn-${suffix}-${Date.now()}`,
        items: [{ variantId: f.product.variants[0]!.id, quantity: 1 }],
        customerName: "Farhan Ali",
        phone: randomPkPhone(),
        cityId: lahore.id,
        addressLine: "House 2, Johar Town, Lahore",
        couponCode: pctCode,
        paymentMethod: "cod",
      });
      orderNumbers.push(orderRes.orderNumber);

      await page.reload();
      await page.waitForLoadState("networkidle");
      await page.getByRole("button", { name: "Delete coupon" }).click();
      const alert = page.getByRole("alertdialog");
      await expect(alert).toBeVisible();
      await alert.getByRole("button", { name: /Delete/i }).click();
      await expect(alert.getByRole("alert")).toContainText(/already been redeemed/i);

      await assertNoOverflow(page, "/admin/coupons/[id]");
      errors.assertClean();
    } finally {
      await guest.dispose();
      cleanupDbRows({ orderNumbers, couponIds });
      await cleanupCatalogFixture(admin, bag);
    }
  });

  test("staff RBAC blocks /admin/customers, /admin/coupons, /admin/settings/payments and hides sales (Tier 2 & Tier 4)", async ({
    browser,
  }, testInfo) => {
    test.setTimeout(60_000);
    const suffix = uniqueSuffix(testInfo.project.name);
    const staffEmail = `qa-crm-staff.${suffix}@zainwear.test`;
    const staffPassword = `Staff#${suffix}1`;
    const userIds: string[] = [];

    const adminCtx = await browser.newContext({
      baseURL: testInfo.project.use.baseURL,
      storageState: ADMIN_STATE,
    });
    const adminReq = adminCtx.request;
    try {
      const createRes = await adminReq.post("/api/admin/users", {
        data: { name: `QA CRM Staff ${suffix}`, email: staffEmail, password: staffPassword, role: "staff" },
        headers: MUTATION_HEADERS,
      });
      expect(createRes.ok(), await createRes.text()).toBe(true);
      const createdStaffId = findUserIdByEmail(staffEmail);
      if (createdStaffId) userIds.push(createdStaffId);
    } finally {
      await adminCtx.close();
    }

    const staffCtx = await browser.newContext({ ...testInfo.project.use, storageState: undefined });
    const page = await staffCtx.newPage();
    const errors = attachErrorCollectors(page, {
      allowStatus: (res) => res.status() === 403,
    });

    try {
      const signIn = await page.request.post("/api/auth/sign-in/email", {
        data: { email: staffEmail, password: staffPassword },
        headers: MUTATION_HEADERS,
      });
      expect(signIn.ok()).toBe(true);

      await page.goto("/admin");
      await page.waitForLoadState("networkidle");
      await expect(page.getByTestId("dashboard-sales-today")).toHaveCount(0);
      await expect(page.getByRole("link", { name: "Customers", exact: true })).toHaveCount(0);
      await expect(page.getByRole("link", { name: "Coupons", exact: true })).toHaveCount(0);
      await expect(page.getByRole("link", { name: "Payments", exact: true })).toHaveCount(0);

      for (const restricted of ["/admin/customers", "/admin/coupons", "/admin/settings/payments"]) {
        await page.goto(restricted);
        await page.waitForLoadState("networkidle");
        await expect(page.getByText(/You don't have access to this page/i)).toBeVisible();
      }

      for (const apiPath of [
        "/api/admin/customers",
        "/api/admin/coupons",
        "/api/admin/settings/payments",
      ]) {
        expect((await page.request.get(apiPath)).status()).toBe(403);
      }

      errors.assertClean();
    } finally {
      await staffCtx.close();
      cleanupDbRows({ userIds });
    }
  });
});

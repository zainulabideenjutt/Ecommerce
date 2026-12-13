import { expect, test } from "@playwright/test";
import { ADMIN_STATE } from "./auth-state";
import {
  assertNoOverflow,
  attachErrorCollectors,
  randomPkPhone,
  uniqueSuffix,
  visibleButton,
} from "./helpers/assertions";
import { cleanupDbRows, clearRateLimits } from "./helpers/db";
import {
  apiJson,
  cleanupCatalogFixture,
  createEmptyCleanupBag,
  seedCatalogFixture,
  seedCoupon,
} from "./helpers/fixtures";
import { withSettingsLock } from "./helpers/assertions";

// Matches SETTINGS_SPEC = /settings\.spec\.ts/ so Playwright schedules this file strictly
// in the sequential `*-settings` projects after `mobile-375`, `tablet-768`, and `desktop-1280`.

test.use({ storageState: ADMIN_STATE });
test.skip(
  !process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD,
  "ADMIN_EMAIL / ADMIN_PASSWORD not set in .env",
);

test.beforeEach(() => {
  clearRateLimits(["auth:%", "checkout%"]);
});

interface PaymentSettingsSnapshot {
  cod: { enabled: boolean; maxOrderValue: number | null };
  jazzcash: {
    enabled: boolean;
    sandbox: boolean;
    merchantIdSet: boolean;
    passwordSet: boolean;
    integritySaltSet: boolean;
    merchantIdMasked: string | null;
  };
  easypaisa: {
    enabled: boolean;
    sandbox: boolean;
    storeIdSet: boolean;
    hashKeySet: boolean;
    storeIdMasked: string | null;
  };
}

interface DeliverySettingsSnapshot {
  chargeEnabled: boolean;
  freeAboveEnabled: boolean;
  freeAboveAmount: number | null;
  codEnabled: boolean;
  codMaxOrderValue: number | null;
  openParcelText: string;
}

test.describe("Admin Payment Settings (AES-256-GCM) & Global Delivery/Checkout Rules (Tiers 1, 3, 4)", () => {
  test("write-only AES-256-GCM payment credentials preserve secrets and never leak plaintext (Tiers 1–2)", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const errors = attachErrorCollectors(page);

    await withSettingsLock(async () => {
      const original = await apiJson<PaymentSettingsSnapshot>(
        page.request,
        "GET",
        "/api/admin/settings/payments",
      );

      try {
        await page.goto("/admin/settings/payments");
        await page.waitForLoadState("networkidle");
        await expect(page.getByRole("heading", { level: 2, name: "Payments & Coupons" })).toBeVisible();
        await expect(page.getByText(/AES-256-GCM/i).first()).toBeVisible();
        // D8 compliance: zero card/Stripe/bank transfer fields
        await expect(page.locator("body")).not.toContainText(/Stripe|Credit card|Bank transfer/i);
        await assertNoOverflow(page, "/admin/settings/payments");

        const jcSecretPass = "JC-SECRET-987654";
        const jcSecretSalt = "JC-SALT-554433";
        const epHashKey = "EP-HASHKEY-112233";
        const epApiPass = "EP-API-PASS-7788";

        const jcSwitch = page.getByRole("switch", { name: /Enable JazzCash/i });
        if ((await jcSwitch.getAttribute("aria-checked")) !== "true") await jcSwitch.click();
        await page.getByLabel("Merchant ID").fill("JC_MERCH_1234");
        await page.getByLabel("Password", { exact: true }).fill(jcSecretPass);
        await page.getByLabel("Integrity Salt").fill(jcSecretSalt);

        const epSwitch = page.getByRole("switch", { name: /Enable Easypaisa/i });
        if ((await epSwitch.getAttribute("aria-checked")) !== "true") await epSwitch.click();
        await page.getByLabel("Store ID").fill("EP_STORE_5678");
        await page.getByLabel("Hash Key").fill(epHashKey);
        await page.getByLabel("Account number").fill("EP_ACCOUNT_9911");
        await page.getByLabel("API username").fill("ep-api-user");
        await page.getByLabel("API password").fill(epApiPass);

        await page.getByRole("button", { name: "Save settings" }).click();
        await expect(page.getByText("Payment settings saved.")).toBeVisible();

        // Reload and verify masked state & zero plaintext leakage in DOM + API JSON
        await page.reload();
        await page.waitForLoadState("networkidle");
        await expect(page.getByText("Configured · Encrypted").first()).toBeVisible();

        const html = await page.content();
        const bodyText = await page.locator("body").innerText();
        const apiAfter = await apiJson<PaymentSettingsSnapshot>(
          page.request,
          "GET",
          "/api/admin/settings/payments",
        );
        const serializedApi = JSON.stringify(apiAfter);

        for (const secret of [jcSecretPass, jcSecretSalt, epHashKey, epApiPass]) {
          expect(html).not.toContain(secret);
          expect(bodyText).not.toContain(secret);
          expect(serializedApi).not.toContain(secret);
        }
        expect(apiAfter.jazzcash.passwordSet).toBe(true);
        expect(apiAfter.jazzcash.integritySaltSet).toBe(true);
        expect(apiAfter.easypaisa.hashKeySet).toBe(true);

        // Save again with blank secret inputs -> preserves encrypted secrets
        await page.getByRole("button", { name: "Save settings" }).click();
        await expect(page.getByText("Payment settings saved.")).toBeVisible();
        const apiPreserved = await apiJson<PaymentSettingsSnapshot>(
          page.request,
          "GET",
          "/api/admin/settings/payments",
        );
        expect(apiPreserved.jazzcash.passwordSet).toBe(true);
        expect(apiPreserved.easypaisa.hashKeySet).toBe(true);
        errors.assertClean();
      } finally {
        await apiJson(page.request, "PUT", "/api/admin/settings/payments", {
          cod: {
            enabled: original.cod.enabled,
            maxOrderValue: original.cod.maxOrderValue,
          },
          jazzcash: {
            enabled: original.jazzcash.enabled,
            sandbox: original.jazzcash.sandbox,
            merchantId: original.jazzcash.merchantIdSet ? undefined : null,
            password: original.jazzcash.passwordSet ? undefined : null,
            integritySalt: original.jazzcash.integritySaltSet ? undefined : null,
          },
          easypaisa: {
            enabled: original.easypaisa.enabled,
            sandbox: original.easypaisa.sandbox,
            storeId: original.easypaisa.storeIdSet ? undefined : null,
            hashKey: original.easypaisa.hashKeySet ? undefined : null,
          },
        });
      }
    });
  });

  test("D6 pre-coupon free-delivery threshold, COD max cutoff & JazzCash checkout creation (Tiers 3–4)", async ({
    page,
    browser,
    playwright,
  }, testInfo) => {
    test.setTimeout(120_000);
    const admin = page.request;
    const bag = createEmptyCleanupBag();
    const orderNumbers: string[] = [];
    const suffix = uniqueSuffix(testInfo.project.name);

    await withSettingsLock(async () => {
      const origPay = await apiJson<PaymentSettingsSnapshot>(
        admin,
        "GET",
        "/api/admin/settings/payments",
      );
      const origDelivery = await apiJson<DeliverySettingsSnapshot>(
        admin,
        "GET",
        "/api/admin/settings/delivery",
      );

      const { zones: origZones } = await apiJson<{ zones: Array<{ id: number }> }>(
        admin,
        "GET",
        "/api/admin/delivery-zones",
      );
      let tempZoneId: number | null = null;

      const guestCtx = await browser.newContext({ ...testInfo.project.use, storageState: undefined });
      const guestPage = await guestCtx.newPage();
      const errors = attachErrorCollectors(guestPage);

      try {
        if (origZones.length === 0) {
          const created = await apiJson<{ id: number }>(admin, "POST", "/api/admin/delivery-zones", {
            name: "Rest of Pakistan QA",
            fee: 25_000,
            isDefault: true,
          });
          tempZoneId = created.id;
        }
        // Configure COD max = Rs. 4,000; free delivery >= Rs. 5,000; enable JazzCash & Easypaisa
        await apiJson(admin, "PATCH", "/api/admin/settings/delivery", {
          chargeEnabled: true,
          freeAboveEnabled: true,
          freeAboveAmount: 500_000, // Rs. 5,000
          codEnabled: true,
          codMaxOrderValue: 400_000, // Rs. 4,000
        });
        await apiJson(admin, "PUT", "/api/admin/settings/payments", {
          cod: { enabled: true, maxOrderValue: 400_000 },
          jazzcash: {
            enabled: true,
            sandbox: true,
            merchantId: "JC_E2E_1234",
            password: "JC_PASS_E2E",
            integritySalt: "JC_SALT_E2E",
          },
          easypaisa: {
            enabled: true,
            sandbox: true,
            storeId: "EP_E2E_5678",
            hashKey: "EP_KEY_E2E",
            accountNum: "EP_ACC_E2E",
            username: "EP_USER_E2E",
            password: "EP_PASS_E2E",
          },
        });

        // Product Rs. 5,500 + Coupon -Rs. 1,000 -> net Rs. 4,500
        // D6: 5,500 >= 5,000 before coupon -> Delivery MUST be Free!
        // COD max: 4,500 > 4,000 -> COD disabled (COD_MAX_VALUE), JazzCash/Easypaisa enabled!
        const f = await seedCatalogFixture(admin, `d6jc-${suffix}`, {
          price: 550_000,
          primaryStock: 4,
          imageCount: 1,
        });
        bag.productIds.push(f.product.id);
        bag.categoryIds.push(f.categoryId);
        bag.brandIds.push(f.brandId);
        bag.tagIds.push(f.tagId);

        const couponCode = `D6SAVE${suffix.toUpperCase()}`.slice(0, 16);
        await seedCoupon(admin, { code: couponCode, type: "fixed", value: 100_000, isActive: true }, bag);

        await guestPage.goto(f.product.url);
        await guestPage.waitForLoadState("networkidle");
        await visibleButton(guestPage, "Add to bag").click();
        await expect(guestPage.getByTestId("cart-drawer")).toBeVisible();
        await guestPage.goto("/cart");
        await guestPage.waitForLoadState("networkidle");

        await guestPage
          .getByLabel("Promo code")
          .or(guestPage.getByPlaceholder("Enter coupon code"))
          .first()
          .fill(couponCode);
        await guestPage.getByRole("button", { name: "Apply", exact: true }).click();
        await expect(guestPage.getByTestId("cart-delivery")).toHaveText("Free");
        await expect(guestPage.getByTestId("cart-total")).toHaveText("Rs. 4,500");

        await guestPage.getByRole("link", { name: "Proceed to checkout" }).locator("visible=true").first().click();
        await expect(guestPage).toHaveURL(/\/checkout$/);

        await guestPage.getByLabel("Full name").fill("Saad Qureshi");
        await guestPage.getByLabel("Mobile number").fill(randomPkPhone());
        await guestPage.getByRole("combobox", { name: "City" }).click();
        await guestPage.getByRole("option", { name: "Lahore", exact: true }).click();
        await guestPage.getByLabel("Full address").fill("House 11, Model Town, Lahore");

        await expect(guestPage.getByTestId("cod-reason")).toHaveAttribute("data-reason", "COD_MAX_VALUE");
        await expect(guestPage.getByRole("radio", { name: /Cash on Delivery/ })).toBeDisabled();

        const jazzcashRadio = guestPage.getByRole("radio", { name: /JazzCash/ });
        await expect(jazzcashRadio).toBeEnabled();
        await jazzcashRadio.check();

        // Intercept POST /api/checkout/orders response to verify order creation & online redirectUrl
        const orderResponsePromise = guestPage.waitForResponse(
          (res) => res.url().includes("/api/checkout/orders") && res.request().method() === "POST",
        );
        await visibleButton(guestPage, "Place order").click();
        const orderResponse = await orderResponsePromise;
        expect(orderResponse.status()).toBe(201);
        const placed = (await orderResponse.json()) as {
          orderNumber: string;
          redirectUrl: string | null;
        };
        orderNumbers.push(placed.orderNumber);
        expect(placed.redirectUrl).toBe(`/checkout/pay/${placed.orderNumber}`);

        await assertNoOverflow(guestPage, "/checkout online payment");
        errors.assertClean();
      } finally {
        await guestCtx.close();
        const freshAdmin = await playwright.request.newContext({
          baseURL: testInfo.project.use.baseURL,
          storageState: ADMIN_STATE,
        });
        try {
          await apiJson(freshAdmin, "PATCH", "/api/admin/settings/delivery", {
            chargeEnabled: origDelivery.chargeEnabled,
            freeAboveEnabled: origDelivery.freeAboveEnabled,
            freeAboveAmount: origDelivery.freeAboveAmount,
            codEnabled: origDelivery.codEnabled,
            codMaxOrderValue: origDelivery.codMaxOrderValue,
            openParcelText: origDelivery.openParcelText,
          });
          if (tempZoneId !== null) {
            await freshAdmin.delete(`/api/admin/delivery-zones/${tempZoneId}`, {
              headers: { Origin: "http://localhost:3000" },
            });
          }
          await apiJson(freshAdmin, "PUT", "/api/admin/settings/payments", {
            cod: {
              enabled: origPay.cod.enabled,
              maxOrderValue: origPay.cod.maxOrderValue,
            },
            jazzcash: {
              enabled: origPay.jazzcash.enabled,
              sandbox: origPay.jazzcash.sandbox,
              merchantId: origPay.jazzcash.merchantIdSet ? undefined : null,
              password: origPay.jazzcash.passwordSet ? undefined : null,
              integritySalt: origPay.jazzcash.integritySaltSet ? undefined : null,
            },
            easypaisa: {
              enabled: origPay.easypaisa.enabled,
              sandbox: origPay.easypaisa.sandbox,
              storeId: origPay.easypaisa.storeIdSet ? undefined : null,
              hashKey: origPay.easypaisa.hashKeySet ? undefined : null,
            },
          });
          cleanupDbRows({ orderNumbers, couponIds: bag.couponIds });
          bag.couponIds = [];
          await cleanupCatalogFixture(freshAdmin, bag);
        } finally {
          await freshAdmin.dispose();
        }
      }
    });
  });
});

import { expect, test } from "@playwright/test";
import { ADMIN_STATE } from "./auth-state";
import {
  assertNoOverflow,
  attachErrorCollectors,
  uniqueSuffix,
  visibleButton,
  withSettingsLock,
} from "./helpers/assertions";
import { clearRateLimits } from "./helpers/db";
import {
  apiJson,
  cleanupCatalogFixture,
  createEmptyCleanupBag,
  MUTATION_HEADERS,
  seedCatalogFixture,
} from "./helpers/fixtures";

// Matches SETTINGS_SPEC = /(settings|online-payment)\.spec\.ts/ so Playwright schedules it in
// `*-settings` projects sequentially after parallel store specs finish.
// Covers Phase 13 (FR-S.0–S.3, FR-A6.3), Phase 11 WhatsApp connection UI (FR-10.1, D7),
// and the closed-summary mobile coupon error on /checkout.

test.use({ storageState: ADMIN_STATE });
test.skip(
  !process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD,
  "ADMIN_EMAIL / ADMIN_PASSWORD not set in .env",
);

test.beforeEach(() => {
  clearRateLimits(["auth:%", "checkout%"]);
});

interface DeliverySettingsSnapshot {
  chargeEnabled: boolean;
  freeAboveEnabled: boolean;
  freeAboveAmount: number | null;
  codEnabled: boolean;
  codMaxOrderValue: number | null;
  openParcelText: string;
  returnWindowDays: number;
}

test.describe("Delivery zones, WhatsApp connection UI & mobile checkout coupon message", () => {
  test("WhatsApp connection screen renders from Notifications banner with templates, validation and no overflow", async ({
    page,
  }) => {
    const errors = attachErrorCollectors(page);

    await page.goto("/admin/settings/notifications");
    await page.waitForLoadState("networkidle");

    const banner = page.getByTestId("whatsapp-status-banner");
    await expect(banner).toBeVisible();
    await expect(banner).toContainText("WhatsApp Business");
    await assertNoOverflow(page, "/admin/settings/notifications");

    await banner.getByRole("link", { name: /Connect WhatsApp|WhatsApp settings/ }).click();
    await expect(page).toHaveURL(/\/admin\/settings\/notifications\/whatsapp$/);
    await expect(page.getByRole("heading", { level: 1, name: "Connect WhatsApp" })).toBeVisible();

    await expect(page.getByTestId("whatsapp-status-card")).toBeVisible();
    await expect(page.getByTestId("whatsapp-templates-card")).toContainText("Sign-in code");
    await expect(page.getByTestId("whatsapp-templates-card")).toContainText("Order received");
    await expect(page.getByText("How to connect")).toBeVisible();
    await expect(page.getByText("Meta charges a small fee per message.")).toBeVisible();

    // Client-side validation rejects non-numeric Meta IDs without hitting the network
    await page.getByLabel("Phone number ID").fill("0300-not-an-id");
    await page.getByLabel("WhatsApp Business Account ID").fill("abc");
    await page.getByRole("button", { name: "Save and check connection" }).click();
    await expect(page.getByText(/numbers only/i).first()).toBeVisible();

    await assertNoOverflow(page, "/admin/settings/notifications/whatsapp");
    errors.assertClean();
  });

  test("admin creates delivery zones, assigns cities, turns charges on, and checkout applies city fee + shows closed mobile coupon error", async ({
    page,
    browser,
    playwright,
  }, testInfo) => {
    test.setTimeout(150_000);
    const admin = page.request;
    const bag = createEmptyCleanupBag();
    const suffix = uniqueSuffix(testInfo.project.name);

    await withSettingsLock(async () => {
      const origDelivery = await apiJson<DeliverySettingsSnapshot>(
        admin,
        "GET",
        "/api/admin/settings/delivery",
      );
      const { zones: origZones } = await apiJson<{ zones: Array<{ id: number; isDefault: boolean }> }>(
        admin,
        "GET",
        "/api/admin/delivery-zones",
      );
      const createdZoneIds: number[] = [];

      const guestCtx = await browser.newContext({ ...testInfo.project.use, storageState: undefined });
      const guestPage = await guestCtx.newPage();
      const adminErrors = attachErrorCollectors(page);
      const guestErrors = attachErrorCollectors(guestPage, {
        allowStatus: (res) => res.url().includes("/api/cart/quote") && res.status() === 422,
      });

      try {
        // Ensure charges start off and clear any stray test zones if none were present originally
        await apiJson(admin, "PATCH", "/api/admin/settings/delivery", {
          chargeEnabled: false,
          freeAboveEnabled: false,
        });

        await page.goto("/admin/settings/delivery");
        await page.waitForLoadState("networkidle");
        await expect(page.getByTestId("delivery-zones-card")).toBeVisible();
        await assertNoOverflow(page, "/admin/settings/delivery");

        // 1. Add default zone ("Rest of Pakistan" -> Rs. 300)
        await page.getByTestId("delivery-zones-card").getByRole("link", { name: "Add zone" }).click();
        await expect(page).toHaveURL(/\/admin\/settings\/delivery\/zones\/new$/);
        await expect(page.getByRole("heading", { level: 1, name: "Add delivery zone" })).toBeVisible();

        const restZoneName = `Rest PK ${suffix}`;
        await page.getByLabel("Zone name").fill(restZoneName);
        await page.getByLabel("Delivery fee").fill("300");
        await expect(page.getByText(/Product page: Delivery Rs\. 300/)).toBeVisible();
        await assertNoOverflow(page, "/admin/settings/delivery/zones/new");
        await page.getByRole("button", { name: "Save zone" }).click();

        await expect(page).toHaveURL(/\/admin\/settings\/delivery$/);
        await expect(page.getByTestId("delivery-zones-card")).toContainText(restZoneName);
        await expect(page.getByTestId("delivery-zones-card")).toContainText("Rs. 300");

        // 2. Add Lahore zone ("Lahore Same City" -> Rs. 150) with Lahore selected
        await page.getByTestId("delivery-zones-card").getByRole("link", { name: "Add zone" }).click();
        await expect(page).toHaveURL(/\/admin\/settings\/delivery\/zones\/new$/);
        const lahoreZoneName = `Lahore ${suffix}`;
        await page.getByLabel("Zone name").fill(lahoreZoneName);
        await page.getByLabel("Delivery fee").fill("150");
        await page.getByLabel("Search cities").fill("Lahore");
        await page.getByRole("checkbox", { name: "Lahore", exact: true }).click();
        await expect(page.getByTestId("selected-city-chips")).toContainText("Lahore");
        await page.getByRole("button", { name: "Save zone" }).click();

        await expect(page).toHaveURL(/\/admin\/settings\/delivery$/);
        await expect(page.getByTestId("delivery-zones-card")).toContainText(lahoreZoneName);

        const { zones: afterAdd } = await apiJson<{ zones: Array<{ id: number; name: string }> }>(
          admin,
          "GET",
          "/api/admin/delivery-zones",
        );
        for (const z of afterAdd) {
          if (!origZones.some((oz) => oz.id === z.id)) createdZoneIds.push(z.id);
        }

        // 3. Turn delivery charges ON from the Delivery settings form
        const chargeSwitch = page.getByRole("switch", { name: /^Charge for delivery/ });
        if ((await chargeSwitch.getAttribute("aria-checked")) !== "true") {
          await chargeSwitch.click();
        }
        await page.getByRole("button", { name: "Save settings" }).click();
        await expect(page.getByText("Settings saved")).toBeVisible();
        await assertNoOverflow(page, "/admin/settings/delivery with zones");

        // 4. Verify storefront product message, cart pending-city label, checkout city fee & closed mobile coupon error
        const f = await seedCatalogFixture(admin, `zone-${suffix}`, {
          price: 200_000, // Rs. 2,000
          primaryStock: 4,
          imageCount: 1,
        });
        bag.productIds.push(f.product.id);
        bag.categoryIds.push(f.categoryId);
        bag.brandIds.push(f.brandId);
        bag.tagIds.push(f.tagId);

        await guestPage.goto(f.product.url);
        await guestPage.waitForLoadState("networkidle");
        await expect(guestPage.getByRole("main")).toContainText(/Delivery Rs\. 150 to Rs\. 300/);
        await visibleButton(guestPage, "Add to bag").click();
        await expect(guestPage.getByTestId("cart-drawer")).toBeVisible();

        await guestPage.goto("/cart");
        await guestPage.waitForLoadState("networkidle");
        await expect(guestPage.getByText(/Plus delivery to your city/i)).toBeVisible();

        // Apply a coupon that requires Rs. 5,000 minimum on /checkout, then collapse summary on mobile
        await guestPage.goto("/checkout");
        await guestPage.waitForLoadState("networkidle");

        await guestPage.getByRole("combobox", { name: "City" }).click();
        await guestPage.getByRole("option", { name: "Lahore", exact: true }).click();
        await expect(guestPage.getByTestId("checkout-delivery")).toHaveText("Rs. 150");
        await expect(guestPage.getByTestId("checkout-total")).toHaveText("Rs. 2,150");

        await guestPage.getByRole("combobox", { name: "City" }).click();
        await guestPage.getByRole("option", { name: "Karachi", exact: true }).click();
        await expect(guestPage.getByTestId("checkout-delivery")).toHaveText("Rs. 300");
        await expect(guestPage.getByTestId("checkout-total")).toHaveText("Rs. 2,300");

        const isMobileOrTablet = (guestPage.viewportSize()?.width ?? 1280) < 1024;
        if (isMobileOrTablet) {
          await guestPage.getByRole("button", { name: /Show order summary/i }).click();
        }
        await guestPage
          .getByLabel("Promo code")
          .or(guestPage.getByPlaceholder("Enter coupon code"))
          .first()
          .fill("BADCODE99");
        await guestPage.getByRole("button", { name: "Apply", exact: true }).click();
        await expect(guestPage.getByText(/isn't valid/i).locator("visible=true").first()).toBeVisible();

        if (isMobileOrTablet) {
          await guestPage.getByRole("button", { name: /Hide order summary/i }).click();
          await expect(guestPage.getByTestId("checkout-coupon-input")).toBeVisible();
          await expect(guestPage.getByTestId("checkout-coupon-error")).toBeVisible();
          await expect(guestPage.getByTestId("checkout-coupon-error")).toContainText(/isn't valid/i);
        }

        await assertNoOverflow(guestPage, "/checkout with delivery zones");
        adminErrors.assertClean();
        guestErrors.assertClean();
      } finally {
        await guestCtx.close();
        const freshAdmin = await playwright.request.newContext({
          baseURL: testInfo.project.use.baseURL,
          storageState: ADMIN_STATE,
        });
        try {
          await apiJson(freshAdmin, "PATCH", "/api/admin/settings/delivery", {
            chargeEnabled: false,
            freeAboveEnabled: origDelivery.freeAboveEnabled,
            freeAboveAmount: origDelivery.freeAboveAmount,
            codEnabled: origDelivery.codEnabled,
            codMaxOrderValue: origDelivery.codMaxOrderValue,
            openParcelText: origDelivery.openParcelText,
            returnWindowDays: origDelivery.returnWindowDays,
          });
          // Delete non-default created zones first, then the default one
          const { zones: currentZones } = await apiJson<{ zones: Array<{ id: number; isDefault: boolean }> }>(
            freshAdmin,
            "GET",
            "/api/admin/delivery-zones",
          );
          const toDelete = currentZones
            .filter((z) => createdZoneIds.includes(z.id))
            .sort((a, b) => Number(a.isDefault) - Number(b.isDefault));
          for (const z of toDelete) {
            await freshAdmin.delete(`/api/admin/delivery-zones/${z.id}`, { headers: MUTATION_HEADERS });
          }
          if (origDelivery.chargeEnabled) {
            await apiJson(freshAdmin, "PATCH", "/api/admin/settings/delivery", { chargeEnabled: true });
          }
          await cleanupCatalogFixture(freshAdmin, bag);
        } finally {
          await freshAdmin.dispose();
        }
      }
    });
  });
});

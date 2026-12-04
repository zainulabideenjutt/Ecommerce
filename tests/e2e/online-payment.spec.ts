import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { jazzCashHash } from "../../server/payments/jazzcash";
import { ADMIN_STATE } from "./auth-state";
import { assertNoOverflow, randomPkPhone, withSettingsLock } from "./helpers/assertions";
import { clearRateLimits } from "./helpers/db";
import { apiJson, cleanupCatalogFixture, MUTATION_HEADERS, seedCatalogFixture } from "./helpers/fixtures";

// Phase 14 (FR-P.1–P.3, NFR-8, D1): a guest pays a JazzCash order from /checkout/pay/[number].
// JazzCash's sandbox page is stubbed (no real gateway); its response is signed with the same integrity
// salt and sent to our return URL, so the real verification path runs.
// Runs in the "-settings" projects (playwright.config.ts) because it switches JazzCash on store-wide.

test.skip(!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD, "ADMIN_EMAIL / ADMIN_PASSWORD not set in .env");

const SALT = "E2E-SALT-7731";
const MERCHANT = "JC_E2E_PAY";
const JAZZ_SANDBOX = "https://sandbox.jazzcash.com.pk/**";

async function sharedCategory(api: APIRequestContext): Promise<number> {
  const find = async () =>
    (await apiJson<{ categories: Array<{ id: number; slug: string }> }>(api, "GET", "/api/admin/categories")).categories.find((c) => c.slug === "pay-qa");
  const found = await find();
  if (found) return found.id;
  const res = await api.post("/api/admin/categories", { data: { name: "Pay QA", slug: "pay-qa" }, headers: MUTATION_HEADERS });
  if (res.ok()) return ((await res.json()) as { id: number }).id;
  const raced = await find();
  if (!raced) throw new Error(`Could not create the Pay QA category (${res.status()})`);
  return raced.id;
}

async function enableJazzCash(admin: APIRequestContext) {
  await apiJson(admin, "PUT", "/api/admin/settings/payments", {
    cod: { enabled: true, maxOrderValue: null },
    jazzcash: { enabled: true, sandbox: true, merchantId: MERCHANT, password: "JC_E2E_PASS", integritySalt: SALT },
  });
}
const disableJazzCash = (admin: APIRequestContext) =>
  apiJson(admin, "PUT", "/api/admin/settings/payments", { jazzcash: { enabled: false, sandbox: true } });

async function placeJazzCashOrder(request: APIRequestContext, variantId: number) {
  const { cities } = await apiJson<{ cities: { id: number; name: string }[] }>(request, "GET", "/api/store/cities");
  return apiJson<{ orderNumber: string; token: string; grandTotal: number }>(request, "POST", "/api/checkout/orders", {
    idempotencyKey: crypto.randomUUID(),
    items: [{ variantId, quantity: 1 }],
    customerName: "Hira Saleem",
    phone: randomPkPhone(),
    email: "",
    cityId: cities.find((c) => c.name === "Lahore")!.id,
    addressLine: "House 5, Street 9, Johar Town",
    paymentMethod: "jazzcash",
  });
}

/** Opens the pay page as the guest who placed the order (token in localStorage, as after checkout). */
async function openPayPage(page: Page, order: { orderNumber: string; token: string }) {
  await page.addInitScript((ref) => {
    window.localStorage.setItem("zw.recentOrders", JSON.stringify([{ number: ref.orderNumber, token: ref.token, placedAt: Date.now() }]));
  }, order);
  await page.goto(`/checkout/pay/${order.orderNumber}`);
}

/**
 * Clicks Pay and stands in for JazzCash's hosted page: records the form our page posted, then sends
 * JazzCash's signed response (`code` "000" = paid) to pp_ReturnURL and follows its redirect in the browser.
 * The return is posted server-side: Chrome sends `Origin: null` when a public page posts to localhost,
 * which the dev server refuses; through a real public APP_URL the browser does this itself.
 */
async function payAtJazzCash(page: Page, button: RegExp, code: string): Promise<Record<string, string>> {
  let posted: Record<string, string> | null = null;
  await page.route(JAZZ_SANDBOX, async (route) => {
    posted = Object.fromEntries(new URLSearchParams(route.request().postData() ?? ""));
    await route.fulfill({ status: 200, contentType: "text/html", body: "<h1>JazzCash sandbox (stub)</h1>" });
  });
  await page.getByRole("button", { name: button }).click();
  await expect(page.getByRole("heading", { name: "JazzCash sandbox (stub)" })).toBeVisible();
  await page.unroute(JAZZ_SANDBOX);
  expect(posted).not.toBeNull();
  const form: Record<string, string> = posted!;

  const reply: Record<string, string> = {
    pp_Amount: form.pp_Amount ?? "",
    pp_MerchantID: form.pp_MerchantID ?? "",
    pp_ResponseCode: code,
    pp_ResponseMessage: code === "000" ? "Thank you for Using JazzCash" : "Insufficient balance",
    pp_TxnRefNo: form.pp_TxnRefNo ?? "",
    pp_Version: "1.1",
  };
  reply.pp_SecureHash = jazzCashHash(reply, SALT);
  const back = await page.request.post(form.pp_ReturnURL!, { form: reply, maxRedirects: 0 });
  expect(back.status()).toBe(303);
  await page.goto(back.headers().location!);
  return form;
}

test("guest pays with JazzCash: hand-off, declined payment, retry, then payment received (FR-P.2, FR-P.3)", async ({ page, playwright }, testInfo) => {
  test.setTimeout(150_000);
  clearRateLimits(["checkout:%", "pay:%"]);
  const admin = await playwright.request.newContext({ baseURL: testInfo.project.use.baseURL, storageState: ADMIN_STATE });
  const fx = await seedCatalogFixture(admin, `pay${testInfo.project.name.replace(/[^a-z0-9]/gi, "")}`, { categoryId: await sharedCategory(admin) });

  await withSettingsLock(async () => {
    try {
      await enableJazzCash(admin);
      const order = await placeJazzCashOrder(page.request, fx.product.variants[0]!.id);
      const amount = `Rs. ${(order.grandTotal / 100).toLocaleString("en-PK")}`;

      await openPayPage(page, order);
      await expect(page.getByRole("heading", { level: 1, name: "Complete your payment" })).toBeVisible();
      await expect(page.getByTestId("pay-payment-status")).toHaveText("Unpaid");
      await expect(page.getByTestId("pay-hold")).toContainText(/Held for (59|60) min/);
      await expect(page.getByRole("radio", { name: /JazzCash/ })).toBeChecked();
      await expect(page.getByTestId("pay-cod-hint")).toHaveText("Pay in cash when the parcel arrives.");
      await expect(page.getByText(/We never see or store your card details/)).toBeVisible();
      await assertNoOverflow(page);

      // A forged notification is refused.
      const forged = await page.request.post("/api/payments/jazzcash/callback", {
        form: { pp_TxnRefNo: "T0", pp_ResponseCode: "000", pp_Amount: String(order.grandTotal), pp_SecureHash: "FORGED" },
      });
      expect(forged.status()).toBe(400);

      // Pay → JazzCash gets a signed form (no card data on our side) → declined → back here.
      const first = await payAtJazzCash(page, new RegExp(`^Pay ${amount.replace(".", "\\.")} with JazzCash$`), "149");
      expect(first).toMatchObject({ pp_MerchantID: MERCHANT, pp_Amount: String(order.grandTotal), pp_TxnCurrency: "PKR" });
      expect(first.pp_SecureHash).toBe(jazzCashHash(first, SALT));
      await expect(page.getByTestId("pay-banner")).toContainText("Payment didn't go through");
      await expect(page.getByTestId("pay-banner")).toContainText("Insufficient balance");
      await expect(page.getByTestId("pay-payment-status")).toHaveText("Payment failed");
      await expect(page.getByRole("button", { name: "Switch to Cash on Delivery" })).toBeEnabled();

      // Try again → new reference → paid.
      const retry = await payAtJazzCash(page, /^Try again$/, "000");
      expect(retry.pp_TxnRefNo).not.toBe(first.pp_TxnRefNo);
      await expect(page.getByTestId("pay-paid")).toContainText("Payment received");
      await expect(page.getByRole("link", { name: "View order" })).toBeVisible();
      await assertNoOverflow(page);
    } finally {
      await disableJazzCash(admin);
    }
  });
  await cleanupCatalogFixture(admin, fx.bag);
});

test("guest switches an unpaid JazzCash order to Cash on Delivery (FR-P.3)", async ({ page, playwright }, testInfo) => {
  test.setTimeout(120_000);
  clearRateLimits(["checkout:%", "pay:%"]);
  const admin = await playwright.request.newContext({ baseURL: testInfo.project.use.baseURL, storageState: ADMIN_STATE });
  const fx = await seedCatalogFixture(admin, `paycod${testInfo.project.name.replace(/[^a-z0-9]/gi, "")}`, { categoryId: await sharedCategory(admin) });

  await withSettingsLock(async () => {
    try {
      await enableJazzCash(admin);
      const order = await placeJazzCashOrder(page.request, fx.product.variants[0]!.id);
      await openPayPage(page, order);
      await page.getByRole("button", { name: "Switch to Cash on Delivery" }).click();
      await expect(page.getByText("Switched to Cash on Delivery.")).toBeVisible();
      await expect(page.getByTestId("pay-cod")).toContainText("Cash on Delivery");
      await expect(page.getByRole("button", { name: /^Pay Rs\./ })).toHaveCount(0);
    } finally {
      await disableJazzCash(admin);
    }
  });
  await cleanupCatalogFixture(admin, fx.bag);
});

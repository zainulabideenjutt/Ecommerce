import Database from "better-sqlite3";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { DEFAULT_TEMPLATES } from "../../shared/notifications";
import { ADMIN_STATE } from "./auth-state";
import { assertNoOverflow, randomPkPhone, toPlus92, uniqueSuffix, withSettingsLock } from "./helpers/assertions";
import { clearRateLimits } from "./helpers/db";
import { apiJson, cleanupCatalogFixture, MUTATION_HEADERS, seedCatalogFixture } from "./helpers/fixtures";

// Phase 11 (FR-10.1, FR-10.2, FR-A6.5, FR-A3.2, D7): the Admin edits the "Order confirmed" WhatsApp
// message (live preview, variable chips), switches the matching email off, then a COD order is placed
// and confirmed. The queued notify.send jobs carry the edited text, one per active channel.
// Templates are store-wide, so the edit → order → restore part holds the settings lock.

test.skip(!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD, "ADMIN_EMAIL / ADMIN_PASSWORD not set in .env");
test.use({ storageState: ADMIN_STATE });

interface Template {
  id: number;
  event: string;
  channel: "whatsapp" | "email";
  subject: string;
  body: string;
  isActive: boolean;
}

async function templates(api: APIRequestContext): Promise<Template[]> {
  return (await apiJson<{ templates: Template[] }>(api, "GET", "/api/admin/notification-templates")).templates;
}

async function restoreDefaults(api: APIRequestContext) {
  for (const row of await templates(api)) {
    const d = DEFAULT_TEMPLATES[row.event as keyof typeof DEFAULT_TEMPLATES][row.channel];
    await apiJson(api, "PATCH", `/api/admin/notification-templates/${row.id}`, {
      isActive: true,
      body: d.body,
      ...(row.channel === "email" ? { subject: d.subject } : {}),
    });
  }
}

function notifyJobs(recipients: string[]): Array<{ channel: string; event: string; to: string; body: string; subject?: string }> {
  const db = new Database(`${process.env.DATA_DIR ?? "./.data"}/store.db`, { readonly: true });
  try {
    db.pragma("busy_timeout = 5000");
    const rows = db
      .prepare(
        `select payload from jobs where type = 'notify.send' and json_extract(payload, '$.to') in (${recipients.map(() => "?").join(",")}) order by id`,
      )
      .all(...recipients) as Array<{ payload: string }>;
    return rows.map((r) => JSON.parse(r.payload));
  } finally {
    db.close();
  }
}

// One shared category for every run: categories with order history can't be deleted.
async function sharedCategory(api: APIRequestContext): Promise<number> {
  const find = async () =>
    (await apiJson<{ categories: Array<{ id: number; slug: string }> }>(api, "GET", "/api/admin/categories")).categories.find((c) => c.slug === "notify-qa");
  const found = await find();
  if (found) return found.id;
  const res = await api.post("/api/admin/categories", { data: { name: "Notify QA", slug: "notify-qa" }, headers: MUTATION_HEADERS });
  if (res.ok()) return ((await res.json()) as { id: number }).id;
  const raced = await find();
  if (!raced) throw new Error(`Could not create the Notify QA category (${res.status()}): ${await res.text()}`);
  return raced.id;
}

test.beforeAll(() => clearRateLimits(["checkout:%", "auth:%"]));

test("list shows every event with a WhatsApp and an email message (FR-A6.5)", async ({ page }) => {
  await page.goto("/admin/settings/notifications");
  await expect(page.getByRole("heading", { level: 1, name: "Notifications" })).toBeVisible();
  for (const event of ["order_received", "order_confirmed", "order_shipped", "order_delivered", "refund_processed"]) {
    await expect(page.getByTestId(`template-${event}-whatsapp`)).toBeVisible();
    await expect(page.getByTestId(`template-${event}-email`)).toBeVisible();
  }
  await expect(page.getByTestId("template-order_confirmed-whatsapp")).toContainText("is confirmed");
  await expect(page.getByText("{{order_total}}").first()).toBeVisible();
  await assertNoOverflow(page);
});

test("edited message and switched-off channel apply to a confirmed order (FR-10.1, FR-10.2, FR-A3.2)", async ({ page, request }, testInfo) => {
  test.setTimeout(150_000);
  const marker = `QA-${uniqueSuffix(testInfo.project.name)}`;
  const fx = await seedCatalogFixture(request, `notify ${testInfo.project.name}`, { categoryId: await sharedCategory(request) });
  const phone = randomPkPhone();
  const email = `notify-${marker.toLowerCase()}@zainwear.test`;
  const { cities } = await apiJson<{ cities: { id: number; name: string }[] }>(request, "GET", "/api/store/cities");
  const cityId = cities.find((c) => c.name === "Lahore")!.id;

  await withSettingsLock(async () => {
    try {
      // Switch the "Order confirmed" email off from the list.
      await page.goto("/admin/settings/notifications");
      await page.waitForLoadState("networkidle");
      const emailSwitch = page.getByRole("switch", { name: "Send Order confirmed Email message" });
      await expect(emailSwitch).toBeChecked();
      await emailSwitch.click();
      await expect(emailSwitch).not.toBeChecked();
      await expect(page.getByText("Order confirmed Email message turned off")).toBeVisible();

      // Edit the WhatsApp message on its own page; the preview follows the text with sample data.
      await page.getByRole("link", { name: "Edit Order confirmed WhatsApp message" }).click();
      await expect(page).toHaveURL(/\/admin\/settings\/notifications\/\d+$/);
      await expect(page.getByRole("heading", { level: 1 })).toContainText("Order confirmed");
      const body = page.locator("#template-body");
      await body.fill(`${marker} hello `);
      await page.getByRole("button", { name: "Insert {{customer_name}}" }).click();
      await body.press("End");
      await body.pressSequentially(", order #");
      await page.getByRole("button", { name: "Insert {{order_number}}" }).click();
      await expect(body).toHaveValue(`${marker} hello {{customer_name}}, order #{{order_number}}`);
      await expect(page.getByTestId("preview-body")).toHaveText(`${marker} hello Ayesha Khan, order #10234`);
      await assertNoOverflow(page);

      // Unknown variables are refused.
      await body.fill(`${marker} {{tracking_code}}`);
      await page.getByRole("button", { name: "Save message" }).click();
      await expect(page.getByText("Unknown variable: {{tracking_code}}", { exact: false })).toBeVisible();

      await body.fill(`${marker} hello {{customer_name}}, order #{{order_number}}`);
      await page.getByRole("button", { name: "Save message" }).click();
      await expect(page.getByText("Message saved")).toBeVisible();

      // Place a COD order and confirm it: order received goes to both channels, confirmed only to WhatsApp.
      const placed = await apiJson<{ orderNumber: string }>(request, "POST", "/api/checkout/orders", {
        idempotencyKey: crypto.randomUUID(),
        items: [{ variantId: fx.product.variants[0]!.id, quantity: 1 }],
        customerName: "Notify Buyer",
        phone,
        email,
        cityId,
        addressLine: "House 12, Street 4, Model Town",
        paymentMethod: "cod",
      });
      const { orders } = await apiJson<{ orders: { id: number; orderNumber: string }[] }>(request, "GET", `/api/admin/orders?q=${placed.orderNumber}`);
      const orderId = orders.find((o) => o.orderNumber === placed.orderNumber)!.id;
      await apiJson(request, "POST", `/api/admin/orders/${orderId}/confirm`, { via: "whatsapp" });

      const jobs = notifyJobs([toPlus92(phone), email]);
      const received = jobs.filter((j) => j.event === "order_received");
      expect(received.map((j) => j.channel).sort()).toEqual(["email", "whatsapp"]);
      expect(received.find((j) => j.channel === "email")!.subject).toContain(placed.orderNumber);
      const confirmed = jobs.filter((j) => j.event === "order_confirmed");
      expect(confirmed).toHaveLength(1);
      expect(confirmed[0]).toMatchObject({ channel: "whatsapp", to: toPlus92(phone), body: `${marker} hello Notify Buyer, order #${placed.orderNumber}` });
    } finally {
      await restoreDefaults(request);
    }
  }).finally(() => cleanupCatalogFixture(request, fx.bag));
});

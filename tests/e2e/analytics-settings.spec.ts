import Database from "better-sqlite3";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { ADMIN_STATE } from "./auth-state";
import { cleanupDbRows } from "./helpers/db";
import { MUTATION_HEADERS } from "./helpers/fixtures";

// Phase 19 (NFR-10, NFR-11): share tags on a product page, sitemap + robots, and the GA4 / Meta Pixel
// shop events with the purchase event once per order. Turning trackers on is store-wide, so this
// spec runs in the "-settings" projects; the order flow runs at 1280 px only (checkout at every
// size is covered by checkout.spec.ts). The real tracker scripts are stubbed: nothing leaves the PC.

test.skip(!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD, "ADMIN_EMAIL / ADMIN_PASSWORD not set in .env");

test.beforeAll(() => {
  const db = new Database(`${process.env.DATA_DIR ?? "./.data"}/store.db`);
  try {
    db.pragma("busy_timeout = 5000");
    db.prepare("delete from rate_limits where key like 'checkout%' or key like 'order%'").run();
  } finally {
    db.close();
  }
});

async function sharedCategory(request: APIRequestContext): Promise<{ id: number; slug: string }> {
  const find = async () =>
    ((await (await request.get("/api/admin/categories")).json()).categories as Array<{ id: number; slug: string }>).find((c) => c.slug === "checkout-qa");
  const found = await find();
  if (found) return found;
  const res = await request.post("/api/admin/categories", { data: { name: "Checkout QA", slug: "checkout-qa" }, headers: MUTATION_HEADERS });
  if (res.ok()) return (await res.json()) as { id: number; slug: string };
  const raced = await find();
  if (!raced) throw new Error(`Could not create the Checkout QA category (${res.status()})`);
  return raced;
}

async function seedProduct(admin: APIRequestContext, tag: string) {
  const code = `${tag.replace(/[^a-z0-9]/gi, "").slice(0, 6)}${Date.now().toString(36).slice(-5)}`.toLowerCase();
  const category = await sharedCategory(admin);
  const res = await admin.post("/api/admin/products", {
    headers: MUTATION_HEADERS,
    data: {
      name: `Analytics Tracksuit ${code}`,
      slug: `analytics-tracksuit-${code}`,
      categoryId: category.id,
      price: 349_900,
      status: "published",
      metaDescription: "Fleece tracksuit for share preview checks.",
      variants: [{ sku: `ANA-${code.toUpperCase()}`, stock: 5 }],
    },
  });
  expect(res.ok(), await res.text()).toBeTruthy();
  const product = (await res.json()) as { id: number; slug: string; name: string };
  return { ...product, url: `/${category.slug}/${product.slug}` };
}

/** Stub the tracker libraries so the page's own queues (dataLayer, fbq.queue) keep every call. */
async function stubTrackers(page: Page) {
  await page.route(/googletagmanager\.com|connect\.facebook\.net/, (route) =>
    route.fulfill({ status: 200, contentType: "text/javascript", body: "" }),
  );
}

const gaEvents = (page: Page) =>
  page.evaluate(() =>
    ((window as unknown as { dataLayer?: IArguments[] }).dataLayer ?? [])
      .map((a) => Array.from(a))
      .filter((a) => a[0] === "event")
      .map((a) => a[1] as string),
  );
const fbEvents = (page: Page) =>
  page.evaluate(() =>
    ((window as unknown as { fbq?: { queue: unknown[][] } }).fbq?.queue ?? []).filter((a) => a[0] === "track").map((a) => a[1] as string),
  );

test("product page has share tags and the sitemap lists it (NFR-10)", async ({ page, playwright }, testInfo) => {
  const admin = await playwright.request.newContext({ baseURL: testInfo.project.use.baseURL, storageState: ADMIN_STATE });
  let productId: number | undefined;
  try {
    const p = await seedProduct(admin, testInfo.project.name);
    productId = p.id;
    const homeHtml = await (await page.request.get("/")).text();
    const homeHead = homeHtml.slice(0, homeHtml.indexOf("</head>"));
    expect(homeHead).toMatch(/<meta\s+name="facebook-domain-verification"\s+content="56vzyuwi6h3hmchmdbxfwtzz76ecur"\s*\/?>/);

    // Share bots (WhatsApp, Facebook) get the tags in <head>; browsers get them streamed (vinext/Next.js).
    const html = await (await page.request.get(p.url, { headers: { "User-Agent": "facebookexternalhit/1.1" } })).text();
    const head = html.slice(0, html.indexOf("</head>"));
    expect(head).toMatch(/<meta\s+name="facebook-domain-verification"\s+content="56vzyuwi6h3hmchmdbxfwtzz76ecur"\s*\/?>/);
    const tag = (prop: string) => head.match(new RegExp(`<meta property="${prop}" content="([^"]*)"`))?.[1];
    expect(tag("og:title")).toBe(p.name);
    expect(tag("og:description")).toBe("Fleece tracksuit for share preview checks.");
    expect(tag("og:url")).toMatch(new RegExp(`^https?://[^/]+${p.url}$`));
    expect(tag("og:site_name")).toBeTruthy();
    expect(tag("og:locale")).toBe("en_PK");
    expect(head).toMatch(new RegExp(`<link rel="canonical" href="https?://[^"]+${p.url}"`));
    expect(head.match(/property="og:title"/g)).toHaveLength(1);

    await page.goto(p.url);
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", p.name);
    await expect(page).toHaveTitle(new RegExp(`^${p.name} \\| `));

    const sitemap = await (await page.request.get("/sitemap.xml")).text();
    expect(sitemap).toContain(`${p.url}</loc>`);
    const robots = await (await page.request.get("/robots.txt")).text();
    expect(robots).toMatch(/Disallow: \/admin/);
    expect(robots).toMatch(/Sitemap: https?:\/\/.+\/sitemap\.xml/);

    // Drafts drop out of the sitemap.
    await admin.patch(`/api/admin/products/${p.id}`, { headers: MUTATION_HEADERS, data: { status: "draft" } });
    expect(await (await page.request.get("/sitemap.xml")).text()).not.toContain(`${p.url}</loc>`);
  } finally {
    if (productId) await admin.delete(`/api/admin/products/${productId}`, { headers: MUTATION_HEADERS }).catch(() => {});
    await admin.dispose();
  }
});

test("GA4 + Meta Pixel get view, add to bag, checkout and one purchase per order (NFR-11)", async ({ page, playwright }, testInfo) => {
  test.skip(!testInfo.project.name.startsWith("desktop-1280"), "Store-wide tracker IDs: one viewport only.");
  const admin = await playwright.request.newContext({ baseURL: testInfo.project.use.baseURL, storageState: ADMIN_STATE });
  const before = (await (await admin.get("/api/admin/settings/store")).json()) as { ga4Id: string | null; metaPixelId: string | null };
  let productId: number | undefined;
  let orderNumber: string | undefined;
  try {
    const set = await admin.patch("/api/admin/settings/store", { headers: MUTATION_HEADERS, data: { ga4Id: "G-E2ETEST01", metaPixelId: "100200300400" } });
    expect(set.ok(), await set.text()).toBeTruthy();
    const p = await seedProduct(admin, "ga");
    productId = p.id;
    await stubTrackers(page);

    await page.goto(p.url);
    await expect.poll(() => gaEvents(page)).toContain("view_item");
    expect(await fbEvents(page)).toEqual(expect.arrayContaining(["PageView", "ViewContent"]));
    const scripts = await page.locator('script[src*="googletagmanager.com/gtag/js?id=G-E2ETEST01"], script[src*="fbevents.js"]').count();
    expect(scripts).toBe(2);

    await page.getByRole("button", { name: "Add to bag", exact: true }).locator("visible=true").first().click();
    await expect(page.getByTestId("cart-drawer")).toBeVisible();
    await expect.poll(() => gaEvents(page)).toContain("add_to_cart");
    expect(await fbEvents(page)).toContain("AddToCart");

    await page.goto("/checkout");
    await expect(page.getByRole("heading", { name: "Checkout", level: 1 })).toBeVisible();
    await expect.poll(() => gaEvents(page)).toContain("begin_checkout");
    expect(await fbEvents(page)).toContain("InitiateCheckout");

    await page.getByLabel("Full name").fill("Analytics Test");
    await page.getByLabel("Mobile number").fill(`0300${String(Math.floor(Math.random() * 10_000_000)).padStart(7, "0")}`);
    await page.getByRole("combobox", { name: "City" }).click();
    await page.getByRole("option", { name: "Lahore", exact: true }).click();
    await page.getByLabel("Full address").fill("House 1, Street 2, Model Town");
    await page.getByRole("button", { name: "Place order", exact: true }).locator("visible=true").first().click();

    await expect(page.getByRole("heading", { name: "We have received your order" })).toBeVisible();
    orderNumber = (await page.getByTestId("order-number").innerText()).trim();
    await expect.poll(() => gaEvents(page)).toContain("purchase");
    expect((await gaEvents(page)).filter((e) => e === "purchase")).toHaveLength(1);
    expect((await fbEvents(page)).filter((e) => e === "Purchase")).toHaveLength(1);
    const purchase = await page.evaluate(() =>
      ((window as unknown as { dataLayer: IArguments[] }).dataLayer.map((a) => Array.from(a)).find((a) => a[1] === "purchase")![2]),
    );
    expect(purchase).toMatchObject({ transaction_id: orderNumber, currency: "PKR", value: 3499 });

    // Reloading the order page must not count the order again.
    await page.reload();
    await expect(page.getByTestId("order-number")).toHaveText(orderNumber);
    await expect.poll(() => gaEvents(page)).not.toContain("purchase");
    await page.waitForTimeout(500);
    expect(await gaEvents(page)).not.toContain("purchase");
    expect(await fbEvents(page)).not.toContain("Purchase");
  } finally {
    await admin.patch("/api/admin/settings/store", { headers: MUTATION_HEADERS, data: { ga4Id: before.ga4Id, metaPixelId: before.metaPixelId } }).catch(() => {});
    if (orderNumber) cleanupDbRows({ orderNumbers: [orderNumber] });
    if (productId) await admin.delete(`/api/admin/products/${productId}`, { headers: MUTATION_HEADERS }).catch(() => {});
    await admin.dispose();
  }
});

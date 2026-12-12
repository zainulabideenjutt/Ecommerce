import { expect, test, type APIRequestContext } from "@playwright/test";
import { ADMIN_STATE } from "./auth-state";
import { assertNoOverflow, attachErrorCollectors, randomPkPhone, uniqueSuffix } from "./helpers/assertions";
import { cleanupDbRows, clearRateLimits, findUserIdByEmail } from "./helpers/db";
import { apiJson, cleanupCatalogFixture, createSolidJpeg, MUTATION_HEADERS, seedCatalogFixture } from "./helpers/fixtures";

// Phase 17 (FR-4.6, FR-9.2, FR-A5.3): a customer with a delivered order reviews the product with a
// photo, staff approve it, and the rating shows on the product page and the product cards.

test.skip(!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD, "ADMIN_EMAIL / ADMIN_PASSWORD not set in .env");

const CATEGORY = { name: "Reviews QA", slug: "reviews-qa" };

async function qaCategory(api: APIRequestContext): Promise<number> {
  const find = async () =>
    (await apiJson<{ categories: Array<{ id: number; slug: string }> }>(api, "GET", "/api/admin/categories")).categories.find((c) => c.slug === CATEGORY.slug);
  const found = await find();
  if (found) return found.id;
  const res = await api.post("/api/admin/categories", { data: CATEGORY, headers: MUTATION_HEADERS });
  if (res.ok()) return ((await res.json()) as { id: number }).id;
  const raced = await find();
  if (!raced) throw new Error(`Could not create the ${CATEGORY.name} category (${res.status()})`);
  return raced.id;
}

test("delivered buyer writes a review, staff approve it, shoppers see the rating", async ({ page, browser, playwright }, testInfo) => {
  test.setTimeout(120_000);
  clearRateLimits(["auth:%", "checkout:%", "reviews:%"]);
  const errors = attachErrorCollectors(page);
  const suffix = uniqueSuffix(testInfo.project.name);
  const email = `e2e.review.${suffix}@zainwear.test`;
  const phone = randomPkPhone();
  const admin = await playwright.request.newContext({ baseURL: testInfo.project.use.baseURL, storageState: ADMIN_STATE });
  const categoryId = await qaCategory(admin);
  const fx = await seedCatalogFixture(admin, `rev${testInfo.project.name.replace(/[^a-z0-9]/gi, "")}`, { categoryId });
  const productUrl = `/${CATEGORY.slug}/${fx.product.slug}`;
  const userIds: string[] = [];
  const orderNumbers: string[] = [];
  try {
    // A signed-in customer without a delivered order gets an explanation, not the form.
    const signUp = await page.request.post("/api/auth/sign-up/email", { data: { name: "Ayesha Khan", email, password: "Review-Pass-2026" }, headers: MUTATION_HEADERS });
    expect(signUp.ok(), await signUp.text()).toBe(true);
    userIds.push(findUserIdByEmail(email)!);
    await page.goto(productUrl);
    await expect(page.getByText("No reviews yet")).toBeVisible();
    await page.getByRole("link", { name: "Write a review" }).click();
    await expect(page.getByTestId("review-unavailable")).toContainText("once your order for it has been delivered");

    // Order it and have staff deliver it.
    const { cities } = await apiJson<{ cities: { id: number; name: string }[] }>(page.request, "GET", "/api/store/cities");
    const placed = await apiJson<{ orderNumber: string }>(page.request, "POST", "/api/checkout/orders", {
      idempotencyKey: crypto.randomUUID(),
      items: [{ variantId: fx.product.variants[0]!.id, quantity: 1 }],
      customerName: "Ayesha Khan",
      phone,
      email,
      cityId: cities.find((c) => c.name === "Lahore")!.id,
      addressLine: "House 5, Street 9, Johar Town",
      paymentMethod: "cod",
    });
    orderNumbers.push(placed.orderNumber);
    const list = await apiJson<{ orders: Array<{ id: number; orderNumber: string }> }>(admin, "GET", `/api/admin/orders?q=${placed.orderNumber}`);
    const orderId = list.orders.find((o) => o.orderNumber === placed.orderNumber)!.id;
    await apiJson(admin, "POST", `/api/admin/orders/${orderId}/confirm`, { via: "call" });
    for (const to of ["shipped", "delivered"]) await apiJson(admin, "POST", `/api/admin/orders/${orderId}/status`, { to });

    // My reviews → write it: empty form shows messages, then 4 stars, text and a photo.
    await page.goto("/account/reviews");
    await expect(page.getByRole("heading", { level: 1, name: "My reviews" })).toBeVisible();
    await assertNoOverflow(page);
    await page.getByTestId("reviewable").getByRole("link", { name: /^Write a review for/ }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Write a review" })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Send review" }).click();
    await expect(page.getByText("Choose a star rating.")).toBeVisible();
    await expect(page.getByText("Write at least 10 characters.")).toBeVisible();
    await page.getByRole("radio", { name: /^4 out of 5 stars/ }).check({ force: true });
    await page.getByLabel("Your review").fill("Soft fleece and true to size. <b>Very happy</b> with it.");
    await page.locator("#review-photo").setInputFiles({ name: "hoodie.jpg", mimeType: "image/jpeg", buffer: await createSolidJpeg("#145a5a", 640, 480) });
    await expect(page.getByText("hoodie.jpg")).toBeVisible();
    await assertNoOverflow(page);
    await page.getByRole("button", { name: "Send review" }).click();
    await expect(page).toHaveURL(/\/account\/reviews$/);
    await expect(page.getByTestId("my-review")).toContainText("Waiting for approval");
    await expect(page.getByText("Nothing to review right now")).toBeVisible();

    // Waiting reviews stay off the product page.
    await page.goto(productUrl);
    await expect(page.getByText("No reviews yet")).toBeVisible();

    // Staff approve it.
    const staffContext = await browser.newContext({ ...testInfo.project.use, storageState: ADMIN_STATE });
    const staff = await staffContext.newPage();
    await staff.goto(`/admin/reviews?q=${encodeURIComponent(fx.product.name)}`);
    await expect(staff.getByRole("heading", { level: 1, name: "Reviews" })).toBeVisible();
    await expect(staff.getByText("Order #" + placed.orderNumber)).toBeVisible();
    await assertNoOverflow(staff);
    await staff.waitForLoadState("networkidle");
    await staff.getByRole("button", { name: "Approve the review from Ayesha Khan" }).click();
    await expect(staff.getByText("No matching reviews")).toBeVisible();

    // Shoppers see it with a short name, escaped text, the photo and the average.
    await page.goto(productUrl);
    const section = page.locator("#reviews");
    await expect(section.getByTestId("reviews-average")).toHaveText("4.0");
    await expect(section.getByText("Ayesha K.")).toBeVisible();
    await expect(section.getByText("<b>Very happy</b>")).toBeVisible();
    await expect(section.getByText("Verified purchase")).toBeVisible();
    const photo = section.getByRole("img", { name: "Photo from Ayesha K." });
    await photo.scrollIntoViewIfNeeded();
    await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    await assertNoOverflow(page);
    await page.goto(`/${CATEGORY.slug}`);
    await expect(page.getByRole("article").filter({ hasText: fx.product.name }).getByText("4.0 (1)")).toBeVisible();

    // Once per product.
    await page.goto(`/account/reviews/${fx.product.id}`);
    await expect(page.getByTestId("review-unavailable")).toContainText("already reviewed");

    // Deleting needs a confirmation and takes it off the product page.
    await staff.goto(`/admin/reviews?tab=approved&q=${encodeURIComponent(fx.product.name)}`);
    await staff.waitForLoadState("networkidle");
    await staff.getByRole("button", { name: "Delete the review from Ayesha Khan" }).click();
    await staff.getByRole("alertdialog").getByRole("button", { name: "Delete review" }).click();
    await expect(staff.getByText("No matching reviews")).toBeVisible();
    await page.goto(productUrl);
    await expect(page.getByText("No reviews yet")).toBeVisible();
    await staffContext.close();
    errors.assertClean();
  } finally {
    await cleanupCatalogFixture(admin, fx.bag);
    // Refused while another size still has its product here; the last run removes the category.
    await admin.delete(`/api/admin/categories/${categoryId}`, { headers: MUTATION_HEADERS }).catch(() => {});
    await admin.dispose();
    cleanupDbRows({ userIds, orderNumbers });
  }
});

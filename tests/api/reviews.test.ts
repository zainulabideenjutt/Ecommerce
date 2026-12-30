import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { app } from "@/server/app";
import { getDb } from "@/server/db/client";
import { activityLog, cities, orderItems, orders, products, returnRequestItems, returnRequests, reviews, user } from "@/server/db/schema";
import { seedCities } from "@/server/db/seed/cities";
import { seedSettings } from "@/server/db/seed/settings";
import { setQueue } from "@/server/queue";
import { jobHandlers } from "@/server/queue/handlers";
import { SqliteQueue } from "@/server/queue/sqlite-queue";
import { createProduct } from "@/server/services/products";
import { publicAuthorName } from "@/server/services/reviews";
import { createCategory } from "@/server/services/taxonomy";
import { serveUpload, setStorage, type Storage } from "@/server/storage";
import { productInputSchema } from "@/shared/catalog";
import type { PlaceOrderResult } from "@/shared/orders";
import type { AdminReviewListResult, AdminReviewRow, MyReview, MyReviewsResult, ProductReviewsResult } from "@/shared/reviews";
import type { StorefrontProductDetail, StorefrontProductListResult } from "@/shared/storefront";
import { authed, createUser, ORIGIN, signIn } from "../setup/auth";
import { makeActor } from "../setup/catalog";

// Phase 17 (FR-4.6, FR-9.2, FR-A5.3): only delivered buyers review, once per product; pending reviews
// stay hidden; ratings follow the approved ones.

const TINY_PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGMQMgkDIgYIBQAQDgJxg37E2gAAAABJRU5ErkJggg==", "base64");
const GOOD = { rating: 5, body: "Great fabric and a perfect fit." };

let cityId: number;
let productId: number;
let slug: string;
let variantId: number;
let adminCookie: string;
let files: Map<string, Uint8Array>;
let queue: SqliteQueue;
let ip = 0;

const memoryStorage = (): Storage => ({
  put: async (key, data) => void files.set(key, data),
  get: async (key) => files.get(key) ?? null,
  exists: async (key) => files.has(key),
  delete: async (key) => void files.delete(key),
  url: (key) => `/uploads/${key}`,
});

beforeEach(async () => {
  const db = getDb();
  seedSettings(db);
  seedCities(db);
  files = new Map();
  setStorage(memoryStorage());
  queue = new SqliteQueue(db);
  setQueue(queue);
  cityId = db.select().from(cities).all().find((c) => c.name === "Lahore")!.id;
  const categoryId = createCategory(db, makeActor(db), { name: "Reviewed" }).id;
  const product = createProduct(
    db,
    makeActor(db),
    productInputSchema.parse({ name: "Reviewed Tracksuit", categoryId, price: 300_000, status: "published", variants: [{ sku: "REV-M", stock: 50 }] }),
  );
  productId = product.id;
  slug = product.slug;
  variantId = product.variants[0]!.id;
  await createUser("admin");
  adminCookie = await signIn("admin@zainwear.test");
  return () => setStorage(undefined);
});

async function json<T>(res: Response, status: number): Promise<T> {
  const text = await res.text();
  expect(res.status, text).toBe(status);
  return JSON.parse(text) as T;
}

async function customer(name: string) {
  const email = `${name.toLowerCase().replace(/\W/g, "")}@zainwear.test`;
  const created = await createUser("customer", email);
  getDb().update(user).set({ name }).where(eq(user.id, created.id)).run();
  return signIn(email);
}

async function buy(cookie: string | null, status: "shipped" | "delivered" | "returned", quantity = 1) {
  ip += 1;
  const placed = await json<PlaceOrderResult>(
    await app.request("/api/checkout/orders", {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN, "x-forwarded-for": `10.17.0.${ip}`, ...(cookie ? { cookie } : {}) },
      body: JSON.stringify({
        idempotencyKey: crypto.randomUUID(),
        items: [{ variantId, quantity }],
        customerName: "Ayesha Khan",
        phone: "03001234567",
        cityId,
        area: "Johar Town",
        addressLine: "House 5, Street 9, Johar Town",
        paymentMethod: "cod",
      }),
    }),
    201,
  );
  const id = getDb().select().from(orders).where(eq(orders.orderNumber, placed.orderNumber)).get()!.id;
  const post = (path: string, body: unknown) => app.request(`/api/admin/orders/${id}${path}`, authed(adminCookie, { method: "POST", body: JSON.stringify(body) }));
  await json(await post("/confirm", { via: "call" }), 200);
  await json(await post("/status", { to: "shipped" }), 200);
  if (status === "returned") await json(await post("/received-back", {}), 200);
  if (status === "delivered") await json(await post("/status", { to: "delivered" }), 200);
  return { id, ...placed };
}

function review(cookie: string | null, data: unknown, photo?: Uint8Array) {
  ip += 1;
  const form = new FormData();
  form.set("data", JSON.stringify(data));
  if (photo) form.set("photo", new File([photo as BlobPart], "photo.png", { type: "image/png" }));
  return app.request(`/api/products/${productId}/reviews`, {
    method: "POST",
    headers: { origin: ORIGIN, "x-forwarded-for": `10.17.1.${ip}`, ...(cookie ? { cookie } : {}) },
    body: form,
  });
}

const admin = (path: string, method = "GET", body?: unknown, cookie = adminCookie) =>
  app.request(`/api/admin/reviews${path}`, authed(cookie, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }));
const publicReviews = async () => json<ProductReviewsResult>(await app.request(`/api/products/${slug}/reviews`), 200);
const errorCode = async (res: Response, status: number) => (await json<{ error: { code: string } }>(res, status)).error.code;

describe("who can review (FR-9.2)", () => {
  it("needs a sign-in and a delivered order for that product", async () => {
    expect((await review(null, GOOD)).status).toBe(401);

    const cookie = await customer("Ayesha Khan");
    expect(await errorCode(await review(cookie, GOOD), 403)).toBe("REVIEW_NOT_ALLOWED");
    await buy(cookie, "shipped");
    expect(await errorCode(await review(cookie, GOOD), 403)).toBe("REVIEW_NOT_ALLOWED");

    // Someone else's delivered order, and a refused parcel, don't count.
    await buy(null, "delivered");
    await buy(cookie, "returned");
    expect(await errorCode(await review(cookie, GOOD), 403)).toBe("REVIEW_NOT_ALLOWED");

    const order = await buy(cookie, "delivered");
    const mine = await json<MyReviewsResult>(await app.request("/api/me/reviews", authed(cookie)), 200);
    expect(mine.reviews).toEqual([]);
    expect(mine.reviewable).toMatchObject([{ productId, productName: "Reviewed Tracksuit", orderNumber: order.orderNumber }]);

    const { review: created } = await json<{ review: MyReview }>(await review(cookie, GOOD), 201);
    expect(created).toMatchObject({ rating: 5, status: "pending", statusLabel: "Waiting for approval", photo: null });
  });

  it("after a partial return, the pieces the customer kept can still be reviewed", async () => {
    const cookie = await customer("Hamza Ali");
    const order = await buy(cookie, "delivered", 2);
    const db = getDb();
    const item = db.select().from(orderItems).where(eq(orderItems.orderId, order.id)).get()!;
    const giveBack = (qty: number) => {
      db.delete(returnRequests).run();
      const req = db.insert(returnRequests).values({ orderId: order.id, type: "return", reason: "wrong_size", status: "received", createdAt: 1, updatedAt: 1 }).returning().get();
      db.insert(returnRequestItems).values({ returnRequestId: req.id, orderItemId: item.id, qty }).run();
      db.update(orders).set({ status: "returned", returnedAt: Date.now() }).where(eq(orders.id, order.id)).run();
    };
    giveBack(2); // everything went back: nothing left to review
    expect(await errorCode(await review(cookie, GOOD), 403)).toBe("REVIEW_NOT_ALLOWED");
    giveBack(1);
    const mine = await json<MyReviewsResult>(await app.request("/api/me/reviews", authed(cookie)), 200);
    expect(mine.reviewable).toMatchObject([{ productId, orderNumber: order.orderNumber }]);
    await json(await review(cookie, GOOD), 201);
  });

  it("once per product, also after a second order", async () => {
    const cookie = await customer("Ayesha Khan");
    await buy(cookie, "delivered");
    await json(await review(cookie, GOOD), 201);
    await buy(cookie, "delivered");
    expect(await errorCode(await review(cookie, GOOD), 409)).toBe("REVIEW_EXISTS");
    const mine = await json<MyReviewsResult>(await app.request("/api/me/reviews", authed(cookie)), 200);
    expect(mine.reviewable).toEqual([]);
    expect(mine.reviews).toHaveLength(1);
  });

  it("checks stars, text and photo", async () => {
    const cookie = await customer("Ayesha Khan");
    await buy(cookie, "delivered");
    const fields = async (res: Response) => (await json<{ error: { fields: Record<string, string[]> } }>(res, 422)).error.fields;
    expect(await fields(await review(cookie, { rating: 0, body: "short" }))).toMatchObject({ rating: expect.any(Array), body: expect.any(Array) });
    expect(await fields(await review(cookie, { rating: 6, body: GOOD.body }))).toHaveProperty("rating");
    expect(await fields(await review(cookie, GOOD, Buffer.from("not a photo at all")))).toHaveProperty("photo");
    expect(getDb().select().from(reviews).all()).toEqual([]);
  });
});

describe("moderation and ratings (FR-A5.3, FR-4.6)", () => {
  it("pending reviews are hidden; approve, hide and delete update the rating", async () => {
    const [a, b] = [await customer("Ayesha Khan"), await customer("Bilal Ahmed")];
    await buy(a, "delivered");
    await buy(b, "delivered");
    const first = (await json<{ review: MyReview }>(await review(a, GOOD), 201)).review;
    const second = (await json<{ review: MyReview }>(await review(b, { rating: 2, body: "The size runs small for me." }), 201)).review;
    expect(await publicReviews()).toMatchObject({ summary: { average: 0, count: 0 }, reviews: [] });

    const waiting = await json<AdminReviewListResult>(await admin(""), 200);
    expect(waiting.counts).toEqual({ pending: 2, approved: 0, hidden: 0, all: 2 });
    expect((await json<AdminReviewListResult>(await admin("?tab=all&q=runs+small"), 200)).rows.map((r) => r.id)).toEqual([second.id]);
    expect((await json<AdminReviewListResult>(await admin("?tab=all&rating=5"), 200)).rows.map((r) => r.id)).toEqual([first.id]);

    for (const id of [first.id, second.id]) {
      expect(await json<AdminReviewRow>(await admin(`/${id}`, "PATCH", { status: "approved" }), 200)).toMatchObject({ status: "approved" });
    }
    const shown = await publicReviews();
    expect(shown.summary).toMatchObject({ average: 3.5, count: 2 });
    expect(shown.summary.breakdown).toEqual([5, 4, 3, 2, 1].map((rating) => ({ rating, count: rating === 5 || rating === 2 ? 1 : 0 })));
    expect(shown.reviews.map((r) => r.authorName).sort()).toEqual(["Ayesha K.", "Bilal A."]);
    expect(JSON.stringify(shown)).not.toMatch(/Khan|zainwear\.test/);

    // The product page and the cards show the same rating.
    expect(await json<StorefrontProductDetail>(await app.request(`/api/products/${slug}`), 200)).toMatchObject({ ratingAvg: 3.5, ratingCount: 2 });
    expect((await json<StorefrontProductListResult>(await app.request("/api/products"), 200)).items[0]).toMatchObject({ ratingAvg: 3.5, ratingCount: 2 });

    await json(await admin(`/${second.id}`, "PATCH", { status: "hidden" }), 200);
    expect((await publicReviews()).summary).toMatchObject({ average: 5, count: 1 });
    expect((await admin(`/${first.id}`, "DELETE")).status).toBe(204);
    expect((await publicReviews()).summary).toMatchObject({ average: 0, count: 0 });
    expect(getDb().select().from(products).where(eq(products.id, productId)).get()).toMatchObject({ ratingAvg: 0, ratingCount: 0 });

    const logged = getDb().select().from(activityLog).all().map((r) => r.action).filter((x) => x.startsWith("review."));
    expect(logged).toEqual(["review.approve", "review.approve", "review.hide", "review.delete"]);
  });

  it("only admins and staff with the permission moderate", async () => {
    const cookie = await customer("Ayesha Khan");
    await createUser("staff");
    await createUser("staff", "reviews@zainwear.test", ["marketing.reviews"]);
    expect((await app.request("/api/admin/reviews")).status).toBe(401);
    expect((await admin("", "GET", undefined, cookie)).status).toBe(403);
    expect((await admin("", "GET", undefined, await signIn("staff@zainwear.test"))).status).toBe(403);
    expect((await admin("", "GET", undefined, await signIn("reviews@zainwear.test"))).status).toBe(200);
  });

  it("keeps the review and its rating when the order is removed", async () => {
    const cookie = await customer("Ayesha Khan");
    const order = await buy(cookie, "delivered");
    const created = (await json<{ review: MyReview }>(await review(cookie, GOOD), 201)).review;
    await json(await admin(`/${created.id}`, "PATCH", { status: "approved" }), 200);
    getDb().delete(orders).where(eq(orders.id, order.id)).run();
    expect((await publicReviews()).summary.count).toBe(1);
  });
});

describe("review photos", () => {
  it("are private until approved and removed with the review", async () => {
    const cookie = await customer("Ayesha Khan");
    await buy(cookie, "delivered");
    const created = (await json<{ review: MyReview }>(await review(cookie, GOOD, TINY_PNG), 201)).review;
    expect(created.photo).toBeNull(); // still being processed
    await queue.process(jobHandlers, { limit: 10 });
    const keys = [...files.keys()];
    expect(keys).toHaveLength(2);
    expect(keys.every((k) => /^private\/reviews\/.+-(320|1280)\.webp$/.test(k))).toBe(true);
    expect((await serveUpload(keys[0]!)).status).toBe(404);

    const url = `/api/reviews/${created.id}/photo?w=1280`;
    expect((await app.request(url)).status).toBe(404);
    expect((await app.request(url, authed(await customer("Someone Else")))).status).toBe(404);
    for (const viewer of [cookie, adminCookie]) {
      const res = await app.request(url, authed(viewer));
      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("private, no-store");
    }

    await json(await admin(`/${created.id}`, "PATCH", { status: "approved" }), 200);
    const open = await app.request(url);
    expect(open.status).toBe(200);
    expect(open.headers.get("content-type")).toBe("image/png");
    expect((await publicReviews()).reviews[0]!.photo).toEqual({ thumb: `/api/reviews/${created.id}/photo?w=320`, full: url });

    expect((await admin(`/${created.id}`, "DELETE")).status).toBe(204);
    expect(files.size).toBe(0);
  });
});

it("shows a first name and initial, never a phone number or email", () => {
  expect(publicAuthorName("  Ayesha   Bibi Khan ")).toBe("Ayesha K.");
  expect(publicAuthorName("Ayesha")).toBe("Ayesha");
  expect(publicAuthorName("0300 1234567")).toBe("Customer");
  expect(publicAuthorName("a@b.pk")).toBe("Customer");
});

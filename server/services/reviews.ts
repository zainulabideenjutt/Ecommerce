import { randomBytes } from "node:crypto";
import { and, avg, count, desc, eq, inArray, isNotNull, isNull, notExists, or, sql, type SQL } from "drizzle-orm";
import { t } from "@/i18n";
import { imageSources } from "@/shared/images";
import {
  REVIEWS_PAGE_SIZE,
  REVIEW_PHOTO_MAX_BYTES,
  REVIEW_PHOTO_SIZES,
  REVIEW_RATINGS,
  type AdminReviewListResult,
  type AdminReviewRow,
  type AdminReviewTab,
  type MyReview,
  type MyReviewsResult,
  type ProductReviewsResult,
  type PublicReview,
  type ReviewPhoto,
  type ReviewStatus,
  type ReviewableProduct,
  type adminReviewListQuerySchema,
  type reviewInputSchema,
} from "@/shared/reviews";
import type { StorefrontProductImage } from "@/shared/storefront";
import type { z } from "zod";
import type { AuthenticatedUser, StaffUser } from "../auth/middleware";
import { likePattern, type Conn, type DB } from "../db/client";
import { categories, orderItems, orders, productImages, products, reviews } from "../db/schema";
import { AppError, conflict, notFound, validationError } from "../lib/errors";
import { getQueue, type Queue } from "../queue";
import { drainSoon } from "../queue/drain";
import { getStorage, type Storage } from "../storage";
import { logActivity } from "./activity-log";
import { customerOrderWhere } from "./customer-account";
import { detectImageType, type ImageJobPayload, type UploadFile } from "./images";
import { imagesByKey } from "./orders";
import { keptQty } from "./sales";
import { getStorefrontProductDetail, ratingFromStored } from "./storefront-catalog";

// Product reviews (FR-4.6, FR-9.2, FR-A5.3): only customers with a delivered order for the product can
// review it, once; a review is public only while approved; products.rating_* follow the approved ones.

type ReviewRow = typeof reviews.$inferSelect;
type Reviewer = Pick<AuthenticatedUser, "id" | "name" | "phoneNumber" | "phoneNumberVerified">;
interface Meta {
  ipAddress?: string | null;
  now?: number;
}
export interface ReviewDeps {
  storage?: Storage;
  queue?: Queue;
}

const ADMIN_PAGE_SIZE = 20;

export const reviewStatusLabel = (s: ReviewStatus) => t(`reviews.status.${s}`);

/** "Ayesha Khan" → "Ayesha K."; never shows a phone number or email someone used as their name. */
export function publicAuthorName(name: string): string {
  const clean = name.trim().replace(/\s+/g, " ");
  if (!clean || clean.includes("@") || (clean.match(/\d/g)?.length ?? 0) >= 5) return t("reviews.anonymous");
  const parts = clean.split(" ");
  const last = parts.length > 1 ? [...parts[parts.length - 1]!][0] : undefined;
  return last ? `${parts[0]} ${last.toUpperCase()}.` : parts[0]!;
}

// ── Photos ──────────────────────────────────────────────────────────────────

/** The base key has no extension once image.process has written the sizes. */
const photoReady = (key: string | null): key is string => key !== null && !/\.[a-z]+$/.test(key);

function photoOf(row: Pick<ReviewRow, "id" | "photoStorageKey">): ReviewPhoto | null {
  if (!photoReady(row.photoStorageKey)) return null;
  const [thumb, full] = REVIEW_PHOTO_SIZES;
  return { thumb: `/api/reviews/${row.id}/photo?w=${thumb}`, full: `/api/reviews/${row.id}/photo?w=${full}` };
}

const photoFiles = (key: string) => (photoReady(key) ? REVIEW_PHOTO_SIZES.map((w) => `${key}-${w}.webp`) : [key]);

/**
 * Approved photos are public; before approval (or once hidden) only the author and staff who moderate
 * reviews can open them.
 */
export async function reviewPhoto(
  db: Conn,
  id: number,
  width: number,
  viewer: { userId: string | null; canModerate: boolean },
  deps: ReviewDeps = {},
): Promise<{ data: Uint8Array; isPublic: boolean } | null> {
  const row = db.select().from(reviews).where(eq(reviews.id, id)).get();
  if (!row || !photoReady(row.photoStorageKey)) return null;
  const isPublic = row.status === "approved";
  if (!isPublic && !viewer.canModerate && (!viewer.userId || viewer.userId !== row.userId)) return null;
  const size = REVIEW_PHOTO_SIZES.find((w) => w === width) ?? REVIEW_PHOTO_SIZES[0];
  const data = await (deps.storage ?? getStorage()).get(`${row.photoStorageKey}-${size}.webp`);
  return data ? { data, isPublic } : null;
}

function checkPhoto(photo: UploadFile): string {
  if (photo.data.byteLength > REVIEW_PHOTO_MAX_BYTES) throw validationError({ photo: [t("reviews.server.photoTooLarge")] });
  const ext = detectImageType(photo.data);
  if (!ext) throw validationError({ photo: [t("reviews.server.photoType")] });
  return ext;
}

// ── Ratings ─────────────────────────────────────────────────────────────────

/** Re-counts the approved reviews, inside the same transaction as the change. */
function refreshRating(conn: Conn, productId: number) {
  const row = conn
    .select({ n: count(), average: avg(reviews.rating) })
    .from(reviews)
    .where(and(eq(reviews.productId, productId), eq(reviews.status, "approved")))
    .get();
  conn
    .update(products)
    .set({ ratingCount: row?.n ?? 0, ratingAvg: Math.round(Number(row?.average ?? 0) * 100) })
    .where(eq(products.id, productId))
    .run();
}

// ── Storefront (FR-4.6) ─────────────────────────────────────────────────────

const toPublic = (row: ReviewRow): PublicReview => ({
  id: row.id,
  rating: row.rating,
  body: row.body,
  authorName: publicAuthorName(row.authorName),
  photo: photoOf(row),
  createdAt: row.createdAt,
});

export function listProductReviews(db: Conn, productId: number, page = 1): ProductReviewsResult {
  const where = and(eq(reviews.productId, productId), eq(reviews.status, "approved"));
  const perStar = new Map(
    db.select({ rating: reviews.rating, n: count() }).from(reviews).where(where).groupBy(reviews.rating).all().map((r) => [r.rating, r.n]),
  );
  const total = [...perStar.values()].reduce((a, b) => a + b, 0);
  const stored = db.select({ avg: products.ratingAvg }).from(products).where(eq(products.id, productId)).get()?.avg ?? 0;
  const rows = total
    ? db
        .select()
        .from(reviews)
        .where(where)
        .orderBy(desc(reviews.createdAt), desc(reviews.id))
        .limit(REVIEWS_PAGE_SIZE)
        .offset((page - 1) * REVIEWS_PAGE_SIZE)
        .all()
    : [];
  return {
    summary: {
      average: total ? ratingFromStored(stored) : 0,
      count: total,
      breakdown: REVIEW_RATINGS.map((rating) => ({ rating, count: perStar.get(rating) ?? 0 })),
    },
    reviews: rows.map(toPublic),
    page,
    hasMore: page * REVIEWS_PAGE_SIZE < total,
  };
}

/** Same, by slug, for products a shopper can open. */
export function productReviewsBySlug(db: DB, slug: string, page = 1): ProductReviewsResult {
  const product = getStorefrontProductDetail(db, slug);
  if (!product) throw notFound(t("reviews.server.productNotFound"));
  return listProductReviews(db, product.id, page);
}

// ── Customer account (FR-9.2) ───────────────────────────────────────────────

const onSale = and(eq(products.status, "published"), isNull(products.deletedAt));

/**
 * Delivered order lines of this customer whose product is on sale and not reviewed yet, newest first.
 * After a return or exchange, the pieces the customer kept can still be reviewed.
 */
function reviewableLines(db: Conn, customer: Reviewer, productId?: number) {
  return db
    .select({
      productId: products.id,
      productName: products.name,
      slug: products.slug,
      categorySlug: categories.slug,
      variantLabel: orderItems.variantLabel,
      imageKey: orderItems.imageKey,
      orderId: orders.id,
      orderNumber: orders.orderNumber,
      deliveredAt: orders.deliveredAt,
    })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .innerJoin(products, eq(products.id, orderItems.productId))
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .where(
      and(
        customerOrderWhere(customer.id, customer.phoneNumber, customer.phoneNumberVerified),
        inArray(orders.status, ["delivered", "returned", "refunded"]),
        isNotNull(orders.deliveredAt),
        sql`${keptQty} > 0`,
        onSale,
        productId === undefined ? undefined : eq(products.id, productId),
        notExists(
          db
            .select({ one: sql`1` })
            .from(reviews)
            .where(and(eq(reviews.productId, products.id), eq(reviews.userId, customer.id))),
        ),
      ),
    )
    .orderBy(desc(orders.deliveredAt), desc(orderItems.id))
    .all();
}

export function listReviewable(db: Conn, customer: Reviewer, productId?: number): ReviewableProduct[] {
  const latest = new Map<number, ReturnType<typeof reviewableLines>[number]>();
  for (const line of reviewableLines(db, customer, productId)) if (!latest.has(line.productId)) latest.set(line.productId, line);
  const lines = [...latest.values()];
  const snapshots = imagesByKey(db, lines.flatMap((l) => (l.imageKey ? [l.imageKey] : [])));
  const covers = productCovers(db, lines.map((l) => l.productId));
  return lines.map((l) => ({
    productId: l.productId,
    productName: l.productName,
    productHref: `/${l.categorySlug}/${l.slug}`,
    variantLabel: l.variantLabel,
    image: (l.imageKey ? snapshots.get(l.imageKey) : undefined) ?? covers.get(l.productId) ?? null,
    orderNumber: l.orderNumber,
    deliveredAt: l.deliveredAt!,
  }));
}

/** First ready photo of each product. */
function productCovers(db: Conn, productIds: number[]): Map<number, StorefrontProductImage> {
  const map = new Map<number, StorefrontProductImage>();
  if (!productIds.length) return map;
  const rows = db
    .select()
    .from(productImages)
    .where(and(inArray(productImages.productId, productIds), eq(productImages.status, "ready")))
    .orderBy(productImages.sortOrder, productImages.id)
    .all();
  for (const r of rows) {
    if (!map.has(r.productId)) map.set(r.productId, { id: r.id, ...imageSources(r.storageKey, "product"), width: r.width, height: r.height, alt: r.alt });
  }
  return map;
}

export function listMyReviews(db: Conn, customer: Reviewer): MyReviewsResult {
  const rows = db
    .select({ review: reviews, name: products.name, slug: products.slug, categorySlug: categories.slug, status: products.status, deletedAt: products.deletedAt })
    .from(reviews)
    .innerJoin(products, eq(products.id, reviews.productId))
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .where(eq(reviews.userId, customer.id))
    .orderBy(desc(reviews.createdAt), desc(reviews.id))
    .all();
  const covers = productCovers(db, rows.map((r) => r.review.productId));
  return {
    reviewable: listReviewable(db, customer),
    reviews: rows.map(
      (r): MyReview => ({
        id: r.review.id,
        productId: r.review.productId,
        productName: r.name,
        productHref: r.status === "published" && r.deletedAt === null ? `/${r.categorySlug}/${r.slug}` : null,
        image: covers.get(r.review.productId) ?? null,
        rating: r.review.rating,
        body: r.review.body,
        photo: photoOf(r.review),
        status: r.review.status,
        statusLabel: t(`reviews.myStatus.${r.review.status}`),
        createdAt: r.review.createdAt,
      }),
    ),
  };
}

/** 404 for an unknown product, 409 when already reviewed, 403 without a delivered order. */
function assertCanReview(conn: Conn, customer: Reviewer, productId: number) {
  const product = conn.select({ id: products.id }).from(products).where(and(eq(products.id, productId), onSale)).get();
  if (!product) throw notFound(t("reviews.server.productNotFound"));
  const mine = conn.select({ id: reviews.id }).from(reviews).where(and(eq(reviews.productId, productId), eq(reviews.userId, customer.id))).get();
  if (mine) throw conflict("REVIEW_EXISTS", t("reviews.server.exists"));
  const line = reviewableLines(conn, customer, productId)[0];
  if (!line) throw new AppError(403, "REVIEW_NOT_ALLOWED", t("reviews.server.notAllowed"));
  return line;
}

export async function createReview(
  db: DB,
  customer: Reviewer,
  productId: number,
  input: z.output<typeof reviewInputSchema>,
  photo: UploadFile | null,
  meta: Meta = {},
  deps: ReviewDeps = {},
): Promise<{ review: MyReview }> {
  const now = meta.now ?? Date.now();
  const ext = photo ? checkPhoto(photo) : null;
  assertCanReview(db, customer, productId);

  const storage = deps.storage ?? getStorage();
  const storageKey = `private/reviews/${productId}/${randomBytes(8).toString("hex")}`;
  const originalKey = ext ? `${storageKey}.${ext}` : null;
  if (photo && originalKey) await storage.put(originalKey, photo.data);

  let id: number;
  try {
    id = db.transaction((tx) => {
      const line = assertCanReview(tx, customer, productId); // a double submit can't make two reviews
      return tx
        .insert(reviews)
        .values({
          productId,
          userId: customer.id,
          orderId: line.orderId,
          authorName: customer.name,
          rating: input.rating,
          body: input.body,
          photoStorageKey: originalKey,
          status: "pending",
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: reviews.id })
        .get().id;
    });
  } catch (err) {
    if (originalKey) await storage.delete(originalKey);
    throw err;
  }

  if (originalKey) {
    await (deps.queue ?? getQueue()).enqueue<ImageJobPayload>("image.process", { target: "reviewPhoto", id, originalKey, storageKey });
    drainSoon();
  }
  return { review: listMyReviews(db, customer).reviews.find((r) => r.id === id)! };
}

// ── Admin (FR-A5.3) ─────────────────────────────────────────────────────────

const adminRows = (db: Conn) =>
  db
    .select({ review: reviews, productName: products.name, orderNumber: orders.orderNumber })
    .from(reviews)
    .innerJoin(products, eq(products.id, reviews.productId))
    .leftJoin(orders, eq(orders.id, reviews.orderId));

function toAdminRows(db: Conn, rows: Array<{ review: ReviewRow; productName: string; orderNumber: string | null }>): AdminReviewRow[] {
  const covers = productCovers(db, rows.map((r) => r.review.productId));
  return rows.map(({ review, productName, orderNumber }) => ({
    id: review.id,
    productId: review.productId,
    productName,
    image: covers.get(review.productId) ?? null,
    rating: review.rating,
    body: review.body,
    customerName: review.authorName,
    orderId: review.orderId,
    orderNumber,
    photo: photoOf(review),
    status: review.status,
    statusLabel: reviewStatusLabel(review.status),
    createdAt: review.createdAt,
  }));
}

export function listAdminReviews(db: Conn, query: z.output<typeof adminReviewListQuerySchema>): AdminReviewListResult {
  const conds: SQL[] = [];
  if (query.rating) conds.push(eq(reviews.rating, query.rating));
  if (query.q) {
    const pattern = likePattern(query.q);
    const orderPattern = likePattern(query.q.replace(/^#/, ""), "prefix");
    const has = (column: typeof products.name | typeof reviews.authorName | typeof reviews.body) => sql`${column} like ${pattern} escape '\\'`;
    conds.push(or(has(products.name), has(reviews.authorName), has(reviews.body), sql`${orders.orderNumber} like ${orderPattern} escape '\\'`)!);
  }
  // Tab counts follow the search and rating filter, so each tab shows how many it would list.
  const counts: Record<AdminReviewTab, number> = { pending: 0, approved: 0, hidden: 0, all: 0 };
  for (const row of db
    .select({ status: reviews.status, n: count() })
    .from(reviews)
    .innerJoin(products, eq(products.id, reviews.productId))
    .leftJoin(orders, eq(orders.id, reviews.orderId))
    .where(conds.length ? and(...conds) : undefined)
    .groupBy(reviews.status)
    .all()) {
    counts[row.status] = row.n;
    counts.all += row.n;
  }
  const rows = adminRows(db)
    .where(and(...conds, query.tab === "all" ? undefined : eq(reviews.status, query.tab)))
    .orderBy(desc(reviews.createdAt), desc(reviews.id))
    .limit(ADMIN_PAGE_SIZE)
    .offset((query.page - 1) * ADMIN_PAGE_SIZE)
    .all();
  return { rows: toAdminRows(db, rows), total: counts[query.tab], page: query.page, pageSize: ADMIN_PAGE_SIZE, counts };
}

function getReview(conn: Conn, id: number): ReviewRow & { productName: string } {
  const row = conn
    .select({ review: reviews, productName: products.name })
    .from(reviews)
    .innerJoin(products, eq(products.id, reviews.productId))
    .where(eq(reviews.id, id))
    .get();
  if (!row) throw notFound(t("reviews.server.notFound"));
  return { ...row.review, productName: row.productName };
}

export function moderateReview(db: DB, actor: StaffUser, id: number, status: "approved" | "hidden", meta: Meta = {}): AdminReviewRow {
  const now = meta.now ?? Date.now();
  db.transaction((tx) => {
    const review = getReview(tx, id);
    if (review.status === status) return;
    tx.update(reviews).set({ status, updatedAt: now }).where(eq(reviews.id, id)).run();
    refreshRating(tx, review.productId);
    logActivity(
      tx,
      actor,
      {
        action: status === "approved" ? "review.approve" : "review.hide",
        entityType: "review",
        entityId: String(id),
        meta: { product: review.productName, rating: review.rating, customer: review.authorName },
        ipAddress: meta.ipAddress,
      },
      now,
    );
  });
  return toAdminRows(db, adminRows(db).where(eq(reviews.id, id)).all())[0]!;
}

export async function deleteReview(db: DB, actor: StaffUser, id: number, meta: Meta = {}, deps: ReviewDeps = {}): Promise<void> {
  const review = db.transaction((tx) => {
    const row = getReview(tx, id);
    tx.delete(reviews).where(eq(reviews.id, id)).run();
    refreshRating(tx, row.productId);
    logActivity(
      tx,
      actor,
      {
        action: "review.delete",
        entityType: "review",
        entityId: String(id),
        meta: { product: row.productName, rating: row.rating, customer: row.authorName },
        ipAddress: meta.ipAddress,
      },
      meta.now ?? Date.now(),
    );
    return row;
  });
  if (review.photoStorageKey) {
    const storage = deps.storage ?? getStorage();
    await Promise.all(photoFiles(review.photoStorageKey).map((key) => storage.delete(key)));
  }
}

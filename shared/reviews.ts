import { z } from "zod";
import type { StorefrontProductImage } from "./storefront";

// Phase 17 contract: product reviews (FR-4.6, FR-9.2, FR-A5.3). Times are unix ms UTC.

/** pending → approved | hidden; approved ↔ hidden. Only approved reviews are public. */
export const REVIEW_STATUSES = ["pending", "approved", "hidden"] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

export const REVIEW_RATINGS = [5, 4, 3, 2, 1] as const;
export const REVIEW_BODY_MIN = 10;
export const REVIEW_BODY_MAX = 1000;
export const REVIEW_PHOTO_MAX_BYTES = 5 * 1024 * 1024;
export const REVIEW_PHOTO_ACCEPT = "image/jpeg,image/png,image/webp";
/** WebP widths written for a review photo: thumbnail and full view. */
export const REVIEW_PHOTO_SIZES = [320, 1280] as const;
export const REVIEWS_PAGE_SIZE = 6;

/**
 * POST /api/products/:id/reviews (multipart, signed-in customer). Field "data" is JSON matching this
 * schema; optional field "photo" is a JPG/PNG/WebP up to 5 MB. 201 { review: MyReview }.
 * 403 REVIEW_NOT_ALLOWED without a delivered order for the product, 409 REVIEW_EXISTS the second time.
 */
export const reviewInputSchema = z.object({
  rating: z.number({ message: "Choose a star rating." }).int().min(1, "Choose a star rating.").max(5),
  body: z
    .string()
    .trim()
    .min(REVIEW_BODY_MIN, `Write at least ${REVIEW_BODY_MIN} characters.`)
    .max(REVIEW_BODY_MAX, `Keep your review under ${REVIEW_BODY_MAX} characters.`),
});
export type ReviewInput = z.input<typeof reviewInputSchema>;

export interface ReviewPhoto {
  thumb: string;
  full: string;
}

// ── Storefront (FR-4.6) ─────────────────────────────────────────────────────

export interface PublicReview {
  id: number;
  rating: number;
  body: string;
  /** First name and last initial, e.g. "Ayesha K." */
  authorName: string;
  photo: ReviewPhoto | null;
  createdAt: number;
}

export interface ReviewSummary {
  /** One decimal, 0 without reviews. */
  average: number;
  count: number;
  /** Approved reviews per star, 5 → 1. */
  breakdown: Array<{ rating: number; count: number }>;
}

/** GET /api/products/:slug/reviews?page= */
export interface ProductReviewsResult {
  summary: ReviewSummary;
  reviews: PublicReview[];
  page: number;
  hasMore: boolean;
}

export const productReviewsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
});

// ── Customer account (FR-9.2) ───────────────────────────────────────────────

/** A product from a delivered order that the customer hasn't reviewed yet. */
export interface ReviewableProduct {
  productId: number;
  productName: string;
  productHref: string;
  variantLabel: string;
  image: StorefrontProductImage | null;
  orderNumber: string;
  deliveredAt: number;
}

export interface MyReview {
  id: number;
  productId: number;
  productName: string;
  /** Null when the product is no longer on sale. */
  productHref: string | null;
  image: StorefrontProductImage | null;
  rating: number;
  body: string;
  photo: ReviewPhoto | null;
  status: ReviewStatus;
  statusLabel: string;
  createdAt: number;
}

/** GET /api/me/reviews */
export interface MyReviewsResult {
  reviewable: ReviewableProduct[];
  reviews: MyReview[];
}

// ── Admin (FR-A5.3) ─────────────────────────────────────────────────────────

export const ADMIN_REVIEW_TABS = ["pending", "approved", "hidden", "all"] as const;
export type AdminReviewTab = (typeof ADMIN_REVIEW_TABS)[number];

/** GET /api/admin/reviews?tab=&q=&rating=&page= */
export const adminReviewListQuerySchema = z.object({
  tab: z.enum(ADMIN_REVIEW_TABS).default("pending"),
  q: z.string().trim().max(80).optional(),
  rating: z.coerce.number().int().min(1).max(5).optional(),
  page: z.coerce.number().int().min(1).default(1),
});
export type AdminReviewListQuery = z.input<typeof adminReviewListQuerySchema>;

export interface AdminReviewRow {
  id: number;
  productId: number;
  productName: string;
  image: StorefrontProductImage | null;
  rating: number;
  body: string;
  customerName: string;
  orderId: number | null;
  orderNumber: string | null;
  photo: ReviewPhoto | null;
  status: ReviewStatus;
  statusLabel: string;
  createdAt: number;
}

export interface AdminReviewListResult {
  rows: AdminReviewRow[];
  total: number;
  page: number;
  pageSize: number;
  counts: Record<AdminReviewTab, number>;
}

/** PATCH /api/admin/reviews/:id → AdminReviewRow */
export const reviewModerationSchema = z.object({ status: z.enum(["approved", "hidden"]) });
export type ReviewModerationInput = z.input<typeof reviewModerationSchema>;

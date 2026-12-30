import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { t } from "@/i18n";
import { can } from "@/shared/permissions";
import { REVIEW_PHOTO_MAX_BYTES, REVIEW_PHOTO_SIZES, productReviewsQuerySchema, reviewInputSchema } from "@/shared/reviews";
import { getStaffFromHeaders, getUserFromHeaders, requireAuth, type AuthEnv } from "../auth/middleware";
import { detectImageType, imageContentType } from "../lib/image-bytes";
import { getDb } from "../db/client";
import { AppError, notFound, validationError } from "../lib/errors";
import { clientIp, rateLimit } from "../lib/rate-limit";
import { validate } from "../lib/validate";
import { createReview, productReviewsBySlug, reviewPhoto } from "../services/reviews";

// Product reviews for shoppers (FR-4.6, FR-9.2). Mounted at "/" in server/app.ts.

const slugParam = validate("param", z.object({ slug: z.string().trim().min(1).max(100) }));
const idParam = validate("param", z.object({ id: z.coerce.number().int().positive() }));
const photoQuery = validate("query", z.object({ w: z.coerce.number().int().default(REVIEW_PHOTO_SIZES[0]) }));

/** Multipart with a JSON "data" field and an optional "photo" file, like return requests. */
async function readReview(c: Context) {
  const body = await c.req.parseBody().catch(() => {
    throw validationError({ data: [t("reviews.server.badForm")] });
  });
  let data: unknown;
  try {
    data = JSON.parse(typeof body.data === "string" ? body.data : "");
  } catch {
    throw validationError({ data: [t("reviews.server.badForm")] });
  }
  const parsed = reviewInputSchema.safeParse(data);
  if (!parsed.success) {
    const fields: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) (fields[String(issue.path[0] ?? "data")] ??= []).push(issue.message);
    throw validationError(fields);
  }
  const photo = body.photo instanceof File && body.photo.size > 0 ? { name: body.photo.name || "photo", data: new Uint8Array(await body.photo.arrayBuffer()) } : null;
  return { input: parsed.data, photo };
}

export const reviewRoutes = new Hono<AuthEnv>()
  .get("/products/:slug/reviews", slugParam, validate("query", productReviewsQuerySchema), (c) =>
    c.json(productReviewsBySlug(getDb(), c.req.valid("param").slug, c.req.valid("query").page), 200),
  )
  .post(
    "/products/:id/reviews",
    rateLimit({ name: "reviews", limit: 10, windowMs: 10 * 60 * 1000 }),
    requireAuth,
    bodyLimit({
      maxSize: REVIEW_PHOTO_MAX_BYTES + 64 * 1024,
      onError: () => {
        throw new AppError(413, "UPLOAD_TOO_LARGE", t("reviews.server.photoTooLarge"));
      },
    }),
    idParam,
    async (c) => {
      const { input, photo } = await readReview(c);
      return c.json(await createReview(getDb(), c.get("user"), c.req.valid("param").id, input, photo, { ipAddress: clientIp(c) }), 201);
    },
  )
  .get("/reviews/:id/photo", idParam, photoQuery, async (c) => {
    const db = getDb();
    const { id } = c.req.valid("param");
    const { w } = c.req.valid("query");
    // Approved photos need no sign-in, so the session is only looked up when that fails.
    const anonymous = await reviewPhoto(db, id, w, { userId: null, canModerate: false });
    let photo = anonymous;
    if (!photo) {
      const [user, staff] = await Promise.all([getUserFromHeaders(c.req.raw.headers), getStaffFromHeaders(c.req.raw.headers)]);
      photo = await reviewPhoto(db, id, w, { userId: user?.id ?? null, canModerate: staff !== null && can(staff, "marketing.reviews") });
    }
    if (!photo) throw notFound();
    const sniffed = detectImageType(photo.data);
    return c.body(photo.data as Uint8Array<ArrayBuffer>, 200, {
      "Content-Type": sniffed ? imageContentType(sniffed) : "application/octet-stream",
      "Cache-Control": photo.isPublic ? "public, max-age=3600" : "private, no-store",
      "X-Content-Type-Options": "nosniff",
      ...(sniffed ? {} : { "Content-Disposition": "attachment" }),
    });
  });

import { Hono } from "hono";
import { z } from "zod";
import { adminReviewListQuerySchema, reviewModerationSchema } from "@/shared/reviews";
import { requestIp, requirePermission, type AdminEnv } from "../auth/middleware";
import { getDb } from "../db/client";
import { validate } from "../lib/validate";
import { deleteReview, listAdminReviews, moderateReview } from "../services/reviews";

// /api/admin/reviews (FR-A5.3): admins, and staff given "Product reviews" (FR-A8.3).
const canModerate = requirePermission("marketing.reviews");
const idParam = validate("param", z.object({ id: z.coerce.number().int().positive() }));

export const adminReviewRoutes = new Hono<AdminEnv>()
  .get("/reviews", canModerate, validate("query", adminReviewListQuerySchema), (c) => c.json(listAdminReviews(getDb(), c.req.valid("query")), 200))
  .patch("/reviews/:id", canModerate, idParam, validate("json", reviewModerationSchema), (c) =>
    c.json(moderateReview(getDb(), c.get("staff"), c.req.valid("param").id, c.req.valid("json").status, { ipAddress: requestIp(c) }), 200),
  )
  .delete("/reviews/:id", canModerate, idParam, async (c) => {
    await deleteReview(getDb(), c.get("staff"), c.req.valid("param").id, { ipAddress: requestIp(c) });
    return c.body(null, 204);
  });

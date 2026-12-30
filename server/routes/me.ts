import { Hono } from "hono";
import { z } from "zod";
import {
  addressInputSchema,
  addressUpdateSchema,
  changePasswordSchema,
  customerOrdersQuerySchema,
  updateProfileSchema,
} from "@/shared/account";
import { wishlistAddSchema, wishlistMergeSchema } from "@/shared/wishlist";
import { createMiddleware } from "hono/factory";
import { TEAM_PROFILE_MESSAGE } from "@/shared/staff-profile";
import { isStaffRole } from "../auth/permissions";
import { requireAuth, type AuthEnv } from "../auth/middleware";
import { AppError } from "../lib/errors";
import { getDb } from "../db/client";
import { rateLimit } from "../lib/rate-limit";
import { validate } from "../lib/validate";
import {
  addToCustomerWishlist,
  changeCustomerPassword,
  createCustomerAddress,
  deleteCustomerAddress,
  getCustomerProfile,
  listCustomerAddresses,
  listCustomerOrders,
  listCustomerWishlist,
  mergeCustomerWishlist,
  removeFromCustomerWishlist,
  updateCustomerAddress,
  updateCustomerProfile,
} from "../services/customer-account";
import { listMyReviews } from "../services/reviews";

const idParam = validate("param", z.object({ id: z.coerce.number().int().positive() }));
const productIdParam = validate("param", z.object({ productId: z.coerce.number().int().positive() }));

// FR-A8.4: team accounts change their details only on /admin/profile (checked and logged there).
const customersOnly = createMiddleware<AuthEnv>(async (c, next) => {
  if (isStaffRole(c.get("user").role)) throw new AppError(403, "TEAM_ACCOUNT", TEAM_PROFILE_MESSAGE);
  await next();
});

// Authenticated customer account routes, mounted at "/me" in server/app.ts.
export const meRoutes = new Hono<AuthEnv>()
  .use(requireAuth)
  .get("/", (c) => c.json(getCustomerProfile(getDb(), c.get("user").id), 200))
  .patch("/", customersOnly, validate("json", updateProfileSchema), (c) =>
    c.json(updateCustomerProfile(getDb(), c.get("user").id, c.req.valid("json")), 200),
  )
  .post(
    "/password",
    customersOnly,
    rateLimit({ name: "me-password", limit: 5, windowMs: 10 * 60 * 1000 }),
    validate("json", changePasswordSchema),
    async (c) => {
      const authHeaders = await changeCustomerPassword(c.req.raw.headers, c.req.valid("json"));
      if (authHeaders) {
        for (const cookie of authHeaders.getSetCookie()) {
          c.header("Set-Cookie", cookie, { append: true });
        }
      }
      return c.json({ ok: true }, 200);
    },
  )
  .get("/addresses", (c) => c.json({ addresses: listCustomerAddresses(getDb(), c.get("user").id) }, 200))
  .post("/addresses", validate("json", addressInputSchema), (c) =>
    c.json({ address: createCustomerAddress(getDb(), c.get("user").id, c.req.valid("json")) }, 201),
  )
  .patch("/addresses/:id", idParam, validate("json", addressUpdateSchema), (c) =>
    c.json(
      { address: updateCustomerAddress(getDb(), c.get("user").id, c.req.valid("param").id, c.req.valid("json")) },
      200,
    ),
  )
  .delete("/addresses/:id", idParam, (c) => {
    deleteCustomerAddress(getDb(), c.get("user").id, c.req.valid("param").id);
    return c.body(null, 204);
  })
  .get("/orders", validate("query", customerOrdersQuerySchema), (c) =>
    c.json(listCustomerOrders(getDb(), c.get("user"), c.req.valid("query")), 200),
  )
  // FR-9.2: delivered products waiting for a review, and the reviews already written.
  .get("/reviews", (c) => c.json(listMyReviews(getDb(), c.get("user")), 200))
  .get("/wishlist", (c) => c.json({ items: listCustomerWishlist(getDb(), c.get("user").id) }, 200))
  .post("/wishlist", validate("json", wishlistAddSchema), (c) =>
    c.json({ items: addToCustomerWishlist(getDb(), c.get("user").id, c.req.valid("json")) }, 200),
  )
  .delete("/wishlist/:productId", productIdParam, (c) =>
    c.json({ items: removeFromCustomerWishlist(getDb(), c.get("user").id, c.req.valid("param").productId) }, 200),
  )
  .post("/wishlist/merge", validate("json", wishlistMergeSchema), (c) =>
    c.json({ items: mergeCustomerWishlist(getDb(), c.get("user").id, c.req.valid("json")) }, 200),
  );

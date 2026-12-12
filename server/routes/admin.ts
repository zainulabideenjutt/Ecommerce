import { Hono } from "hono";
import { z } from "zod";
import { requireAdmin, requirePermission, requireStaff, requestIp, type AdminEnv } from "../auth/middleware";
import { getDb } from "../db/client";
import { validate } from "../lib/validate";
import { adminCatalogRoutes } from "./admin-catalog";
import { adminContentRoutes } from "./admin-content";
import { adminCouponRoutes } from "./admin-coupons";
import { adminCustomerRoutes } from "./admin-customers";
import { adminHomeRoutes } from "./admin-home";
import { adminNotificationRoutes } from "./admin-notifications";
import { adminOrderRoutes } from "./admin-orders";
import { adminPaymentRoutes } from "./admin-payments";
import { adminReportRoutes } from "./admin-reports";
import { adminReturnRoutes } from "./admin-returns";
import { adminReviewRoutes } from "./admin-reviews";
import { listActivity } from "../services/activity-log";
import { rateLimit } from "../lib/rate-limit";
import { changeOwnEmail, changeOwnPassword, getStaffProfile, updateOwnName } from "../services/staff-profile";
import { changeOwnEmailSchema, changeOwnPasswordSchema, updateOwnNameSchema } from "@/shared/staff-profile";
import { getDashboard } from "../services/dashboard";
import {
  createStaffUser,
  createStaffUserSchema,
  deleteStaffUser,
  listStaffUsers,
  updateStaffUser,
  updateStaffUserSchema,
} from "../services/staff-users";

// /api/admin/* — every route needs a signed-in Admin or Staff (FR-A8.1).
export const adminRoutes = new Hono<AdminEnv>()
  .use(requireStaff)
  .get("/me", (c) => c.json(c.get("staff"), 200))

  // FR-A8.4: the signed-in member's own profile. Name and email: admins only (requireAdmin
  // inside the service too); password: every team member. Rate-limited like sign-in (NFR-7).
  .get("/profile", (c) => c.json(getStaffProfile(getDb(), c.get("staff")), 200))
  .patch("/profile", requireAdmin, validate("json", updateOwnNameSchema), (c) =>
    c.json(updateOwnName(getDb(), c.get("staff"), c.req.valid("json"), { headers: c.req.raw.headers, ipAddress: requestIp(c) }), 200),
  )
  .post(
    "/profile/email",
    requireAdmin,
    rateLimit({ name: "profile-email", limit: 5, windowMs: 10 * 60 * 1000 }),
    validate("json", changeOwnEmailSchema),
    async (c) =>
      c.json(
        await changeOwnEmail(getDb(), c.get("staff"), c.req.valid("json"), { headers: c.req.raw.headers, ipAddress: requestIp(c) }),
        200,
      ),
  )
  .post(
    "/profile/password",
    rateLimit({ name: "profile-password", limit: 5, windowMs: 10 * 60 * 1000 }),
    validate("json", changeOwnPasswordSchema),
    async (c) => {
      await changeOwnPassword(getDb(), c.get("staff"), c.req.valid("json"), { headers: c.req.raw.headers, ipAddress: requestIp(c) });
      return c.json({ ok: true }, 200);
    },
  )
  // Before the catalog routes: /products/export.csv must not match /products/:id.
  .route("/", adminReportRoutes)
  .route("/", adminCatalogRoutes)
  .route("/", adminHomeRoutes)
  .route("/", adminOrderRoutes)
  .route("/", adminContentRoutes)
  .route("/", adminCustomerRoutes)
  .route("/", adminCouponRoutes)
  .route("/", adminPaymentRoutes)
  .route("/", adminNotificationRoutes)
  .route("/", adminReturnRoutes)
  .route("/", adminReviewRoutes)

  // FR-A1.1/A1.2: sales figures only with "See sales figures" (FR-A8.3); null otherwise.
  .get("/dashboard", requirePermission("dashboard.view"), (c) => c.json(getDashboard(getDb(), c.get("staff")), 200))

  .get("/users", requireAdmin, (c) => c.json({ users: listStaffUsers(getDb()) }, 200))
  .post("/users", requireAdmin, validate("json", createStaffUserSchema), async (c) => {
    const created = await createStaffUser(getDb(), c.get("staff"), c.req.valid("json"), { ipAddress: requestIp(c) });
    return c.json(created, 201);
  })
  .patch(
    "/users/:id",
    requireAdmin,
    validate("param", z.object({ id: z.string().min(1) })),
    validate("json", updateStaffUserSchema),
    async (c) => {
      const updated = await updateStaffUser(getDb(), c.get("staff"), c.req.valid("param").id, c.req.valid("json"), {
        headers: c.req.raw.headers,
        ipAddress: requestIp(c),
      });
      return c.json(updated, 200);
    },
  )
  .delete(
    "/users/:id",
    requireAdmin,
    validate("param", z.object({ id: z.string().min(1) })),
    async (c) => {
      await deleteStaffUser(getDb(), c.get("staff"), c.req.valid("param").id, {
        headers: c.req.raw.headers,
        ipAddress: requestIp(c),
      });
      return c.body(null, 204);
    },
  )

  .get(
    "/activity",
    requireAdmin,
    validate("query", z.object({ page: z.coerce.number().int().min(1).default(1) })),
    (c) => c.json(listActivity(getDb(), { page: c.req.valid("query").page }), 200),
  );

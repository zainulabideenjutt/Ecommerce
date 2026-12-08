import { Hono } from "hono";
import { z } from "zod";
import {
  adminCouponListQuerySchema,
  couponInputSchema,
  couponUpdateSchema,
} from "@/shared/coupons";
import { requirePermission, requestIp, type AdminEnv } from "../auth/middleware";
import { getDb } from "../db/client";
import { validate } from "../lib/validate";
import {
  createAdminCoupon,
  deleteAdminCoupon,
  getAdminCoupon,
  listAdminCoupons,
  updateAdminCoupon,
} from "../services/admin-coupons";

const idParam = validate("param", z.object({ id: z.coerce.number().int().positive() }));

// Mounted at "/" inside adminRoutes. FR-A8.1: Coupons management is Admin-only.
const canCoupons = requirePermission("marketing.coupons");

export const adminCouponRoutes = new Hono<AdminEnv>()
  .get("/coupons", canCoupons, validate("query", adminCouponListQuerySchema), (c) =>
    c.json(listAdminCoupons(getDb(), c.req.valid("query")), 200),
  )
  .post("/coupons", canCoupons, validate("json", couponInputSchema), (c) => {
    const created = createAdminCoupon(getDb(), c.get("staff"), c.req.valid("json"), {
      ipAddress: requestIp(c),
    });
    return c.json(created, 201);
  })
  .get("/coupons/:id", canCoupons, idParam, (c) =>
    c.json(getAdminCoupon(getDb(), c.req.valid("param").id), 200),
  )
  .patch("/coupons/:id", canCoupons, idParam, validate("json", couponUpdateSchema), (c) => {
    const updated = updateAdminCoupon(
      getDb(),
      c.get("staff"),
      c.req.valid("param").id,
      c.req.valid("json"),
      { ipAddress: requestIp(c) },
    );
    return c.json(updated, 200);
  })
  .delete("/coupons/:id", canCoupons, idParam, (c) => {
    deleteAdminCoupon(getDb(), c.get("staff"), c.req.valid("param").id, {
      ipAddress: requestIp(c),
    });
    return c.body(null, 204);
  });

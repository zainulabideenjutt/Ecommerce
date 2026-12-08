import { Hono } from "hono";
import { z } from "zod";
import {
  adminReturnListQuerySchema,
  receivedBackSchema,
  refundSchema,
  replacementOrderSchema,
  returnDecisionSchema,
} from "@/shared/returns";
import { requestIp, requirePermission, type AdminEnv } from "../auth/middleware";
import { getDb } from "../db/client";
import { notFound } from "../lib/errors";
import { validate } from "../lib/validate";
import * as returns from "../services/returns";

// /api/admin returns, refunds and exchanges (FR-R.2–R.5, FR-A3.5, D5). Staff and Admin both handle
// them (FR-A8.3 "returns" permissions); every change is in the activity log.
const canRead = requirePermission("returns.manage", "returns.refund");
const canUpdate = requirePermission("returns.manage");
const idParam = validate("param", z.object({ id: z.coerce.number().int().positive() }));

export const adminReturnRoutes = new Hono<AdminEnv>()
  .get("/returns", canRead, validate("query", adminReturnListQuerySchema), (c) => c.json(returns.listAdminReturns(getDb(), c.req.valid("query")), 200))
  .get("/returns/:id", canRead, idParam, (c) => c.json(returns.adminReturnDetail(getDb(), c.req.valid("param").id), 200))
  .get("/returns/:id/photo", canRead, idParam, async (c) => {
    const photo = await returns.returnPhoto(getDb(), c.req.valid("param").id);
    if (!photo) throw notFound();
    return c.body(photo.data as Uint8Array<ArrayBuffer>, 200, {
      "Content-Type": photo.contentType,
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    });
  })
  .post("/returns/:id/approve", canUpdate, idParam, validate("json", returnDecisionSchema), (c) =>
    c.json(returns.decideReturn(getDb(), c.get("staff"), c.req.valid("param").id, "approved", c.req.valid("json").note, { ipAddress: requestIp(c) }), 200),
  )
  .post("/returns/:id/reject", canUpdate, idParam, validate("json", returnDecisionSchema), (c) =>
    c.json(returns.decideReturn(getDb(), c.get("staff"), c.req.valid("param").id, "rejected", c.req.valid("json").note, { ipAddress: requestIp(c) }), 200),
  )
  .post("/returns/:id/replacement-order", canUpdate, idParam, validate("json", replacementOrderSchema), (c) =>
    c.json(returns.createReplacementOrder(getDb(), c.get("staff"), c.req.valid("param").id, c.req.valid("json"), { ipAddress: requestIp(c) }), 201),
  )
  .post("/orders/:id/received-back", canUpdate, idParam, validate("json", receivedBackSchema), (c) =>
    c.json(returns.receiveBack(getDb(), c.get("staff"), c.req.valid("param").id, c.req.valid("json"), { ipAddress: requestIp(c) }), 200),
  )
  .post("/orders/:id/refunds", requirePermission("returns.refund"), idParam, validate("json", refundSchema), (c) =>
    c.json(returns.createRefund(getDb(), c.get("staff"), c.req.valid("param").id, c.req.valid("json"), { ipAddress: requestIp(c) }), 201),
  );

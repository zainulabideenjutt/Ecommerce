import { Hono } from "hono";
import { z } from "zod";
import {
  addBlacklistSchema,
  adminCancelOrderSchema,
  adminOrderListQuerySchema,
  changeOrderStatusSchema,
  confirmOrderSchema,
  editOrderSchema,
} from "@/shared/admin-orders";
import { requestIp, requireAdmin, requirePermission, type AdminEnv } from "../auth/middleware";
import { getDb } from "../db/client";
import { validate } from "../lib/validate";
import * as orders from "../services/admin-orders";
import * as blacklist from "../services/blacklist";
import { renderInvoicePdf } from "../services/invoice";
import { getSetting } from "../services/settings";

// /api/admin order management + blacklist (FR-A3.1–A3.4, FR-C.1–C.3, FR-A4.2). Mounted inside
// adminRoutes (signed-in Staff/Admin). Staff and Admin both read and update orders.
const canRead = requirePermission("orders", "read");
const canUpdate = requirePermission("orders", "update");
const idParam = validate("param", z.object({ id: z.coerce.number().int().positive() }));

export const adminOrderRoutes = new Hono<AdminEnv>()
  .get("/orders", canRead, validate("query", adminOrderListQuerySchema), (c) => c.json(orders.listAdminOrders(getDb(), c.req.valid("query")), 200))
  .get("/orders/:id", canRead, idParam, (c) => c.json(orders.adminOrderDetail(getDb(), c.req.valid("param").id), 200))
  .get("/orders/:id/invoice.pdf", canRead, idParam, async (c) => {
    const db = getDb();
    const invoice = orders.invoiceOrder(db, c.req.valid("param").id);
    const pdf = await renderInvoicePdf(invoice, getSetting(db, "store.name"));
    return c.body(pdf as Uint8Array<ArrayBuffer>, 200, {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="zain-wear-invoice-${invoice.orderNumber}.pdf"`,
      "Cache-Control": "private, no-store",
    });
  })
  .post("/orders/:id/confirm", canUpdate, idParam, validate("json", confirmOrderSchema), (c) =>
    c.json(orders.confirmOrder(getDb(), c.get("staff"), c.req.valid("param").id, c.req.valid("json"), { ipAddress: requestIp(c) }), 200),
  )
  .post("/orders/:id/status", canUpdate, idParam, validate("json", changeOrderStatusSchema), (c) =>
    c.json(orders.changeOrderStatus(getDb(), c.get("staff"), c.req.valid("param").id, c.req.valid("json"), { ipAddress: requestIp(c) }), 200),
  )
  .post("/orders/:id/cancel", canUpdate, idParam, validate("json", adminCancelOrderSchema), (c) =>
    c.json(orders.cancelOrderAsStaff(getDb(), c.get("staff"), c.req.valid("param").id, c.req.valid("json"), { ipAddress: requestIp(c) }), 200),
  )
  .patch("/orders/:id", canUpdate, idParam, validate("json", editOrderSchema), (c) =>
    c.json(orders.editOrder(getDb(), c.get("staff"), c.req.valid("param").id, c.req.valid("json"), { ipAddress: requestIp(c) }), 200),
  )
  .get("/variants/search", canRead, validate("query", z.object({ q: z.string().trim().max(80).default("") })), (c) =>
    c.json(orders.searchVariants(getDb(), c.req.valid("query").q), 200),
  )

  // Blacklist (D2): Staff/Admin list and add; only Admin removes.
  .get("/blacklist", canRead, validate("query", z.object({ q: z.string().trim().max(80).optional() })), (c) =>
    c.json(blacklist.listBlacklist(getDb(), c.req.valid("query").q), 200),
  )
  .post("/blacklist", canUpdate, validate("json", addBlacklistSchema), (c) =>
    c.json(blacklist.addToBlacklist(getDb(), c.get("staff"), c.req.valid("json"), { ipAddress: requestIp(c) }), 201),
  )
  .delete("/blacklist/:phone", requireAdmin, validate("param", z.object({ phone: z.string().min(1).max(30) })), (c) => {
    blacklist.removeFromBlacklist(getDb(), c.get("staff"), c.req.valid("param").phone, { ipAddress: requestIp(c) });
    return c.body(null, 204);
  });

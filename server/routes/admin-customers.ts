import { Hono } from "hono";
import { z } from "zod";
import { adminCustomerListQuerySchema, adminCustomerUpdateSchema } from "@/shared/admin-customers";
import { requirePermission, requestIp, type AdminEnv } from "../auth/middleware";
import { getDb } from "../db/client";
import { validate } from "../lib/validate";
import {
  getAdminCustomerDetail,
  listAdminCustomers,
  updateAdminCustomer,
} from "../services/admin-customers";

const idParam = validate("param", z.object({ id: z.string().min(1) }));

// Mounted at "/" inside adminRoutes (which already applies requireStaff).
// FR-A8.3: Customer CRM needs the "Customers" permissions.
export const adminCustomerRoutes = new Hono<AdminEnv>()
  .get("/customers", requirePermission("customers.view", "customers.edit"), validate("query", adminCustomerListQuerySchema), (c) =>
    c.json(listAdminCustomers(getDb(), c.req.valid("query")), 200),
  )
  .get("/customers/:id", requirePermission("customers.view", "customers.edit"), idParam, (c) =>
    c.json(getAdminCustomerDetail(getDb(), c.req.valid("param").id), 200),
  )
  .patch(
    "/customers/:id",
    requirePermission("customers.edit"),
    idParam,
    validate("json", adminCustomerUpdateSchema),
    async (c) => {
      const updated = await updateAdminCustomer(
        getDb(),
        c.get("staff"),
        c.req.valid("param").id,
        c.req.valid("json"),
        { headers: c.req.raw.headers, ipAddress: requestIp(c) },
      );
      return c.json(updated, 200);
    },
  );

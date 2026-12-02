import { Hono, type Context } from "hono";
import { z } from "zod";
import {
  cancelOrderRequestSchema,
  checkoutQuoteRequestSchema,
  orderLookupRequestSchema,
  ORDER_TOKEN_HEADER,
  placeOrderRequestSchema,
  recentOrdersRequestSchema,
} from "@/shared/orders";
import { getDb } from "../db/client";
import { clientIp, rateLimit } from "../lib/rate-limit";
import { validate } from "../lib/validate";
import { renderInvoicePdf } from "../services/invoice";
import {
  cancelOrderAsGuest,
  checkoutQuote,
  getOrderForGuest,
  lookupOrder,
  orderDetail,
  placeOrder,
  recentOrders,
} from "../services/orders";
import { getSetting } from "../services/settings";

// Checkout (COD) and guest order access (FR-5.5, FR-6.*, FR-8.2–8.4, FR-T.2, NFR-7, NFR-15).

const TEN_MINUTES = 10 * 60 * 1000;
const numberParam = validate("param", z.object({ number: z.string().trim().min(1).max(20) }));
const tokenQuery = validate("query", z.object({ token: z.string().max(128).optional() }));
const guestToken = (c: Context) => c.req.header(ORDER_TOKEN_HEADER) ?? c.req.query("token") ?? null;
const requestMeta = (c: Context) => ({ ipAddress: clientIp(c), userAgent: c.req.header("user-agent") ?? null });

// Mounted at "/checkout".
export const checkoutRoutes = new Hono()
  .post("/quote", validate("json", checkoutQuoteRequestSchema), (c) => c.json(checkoutQuote(getDb(), c.req.valid("json")), 200))
  .post(
    "/orders",
    rateLimit({ name: "checkout", limit: 10, windowMs: TEN_MINUTES }),
    validate("json", placeOrderRequestSchema),
    (c) => c.json(placeOrder(getDb(), c.req.valid("json"), requestMeta(c)), 201),
  );

// Mounted at "/orders". Guest access by token (X-Order-Token header or ?token=).
export const orderRoutes = new Hono()
  .post("/recent", validate("json", recentOrdersRequestSchema), (c) => c.json(recentOrders(getDb(), c.req.valid("json").orders), 200))
  .post("/lookup", rateLimit({ name: "lookup", limit: 10, windowMs: TEN_MINUTES }), validate("json", orderLookupRequestSchema), (c) => {
    const { orderNumber, phone } = c.req.valid("json");
    return c.json(lookupOrder(getDb(), orderNumber, phone), 200);
  })
  .get("/:number/invoice.pdf", numberParam, tokenQuery, async (c) => {
    const db = getDb();
    const order = orderDetail(db, getOrderForGuest(db, c.req.valid("param").number, guestToken(c)));
    const pdf = await renderInvoicePdf(order, getSetting(db, "store.name"));
    return c.body(pdf as Uint8Array<ArrayBuffer>, 200, {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="zain-wear-invoice-${order.orderNumber}.pdf"`,
      "Cache-Control": "private, no-store",
    });
  })
  .get("/:number", numberParam, tokenQuery, (c) => {
    const db = getDb();
    c.header("Cache-Control", "private, no-store");
    return c.json(orderDetail(db, getOrderForGuest(db, c.req.valid("param").number, guestToken(c))), 200);
  })
  .post("/:number/cancel", numberParam, validate("json", cancelOrderRequestSchema), (c) =>
    c.json(cancelOrderAsGuest(getDb(), c.req.valid("param").number, guestToken(c), c.req.valid("json").reason, requestMeta(c)), 200),
  );

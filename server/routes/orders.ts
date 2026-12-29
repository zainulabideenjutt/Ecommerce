import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import {
  cancelOrderRequestSchema,
  checkoutQuoteRequestSchema,
  orderLookupRequestSchema,
  ORDER_TOKEN_HEADER,
  placeOrderRequestSchema,
  recentOrdersRequestSchema,
} from "@/shared/orders";
import { payOrderRequestSchema } from "@/shared/payments";
import { RETURN_PHOTO_MAX_BYTES, returnRequestSchema } from "@/shared/returns";
import { getUserFromHeaders } from "../auth/middleware";
import { getDb } from "../db/client";
import { clientIpFromHeaders } from "../lib/client-ip";
import { rateLimit } from "../lib/rate-limit";
import { validate } from "../lib/validate";
import { getOrderForViewer, lookupOrder, orderDetail, placeOrder, recentOrders, cancelOrderForViewer, checkoutQuote } from "../services/orders";
import { extractMetaCookies } from "../services/meta-capi";
import { getPaymentPage, payOrder } from "../services/payments";
import { createReturnRequest } from "../services/returns";
import { getSetting } from "../services/settings";
import { AppError, validationError } from "../lib/errors";
import { t } from "@/i18n";

// Checkout and guest/customer order access (FR-5.5, FR-6.*, FR-8.2–8.4, FR-T.2, NFR-7, NFR-15).

const TEN_MINUTES = 10 * 60 * 1000;
const numberParam = validate("param", z.object({ number: z.string().trim().min(1).max(20) }));
const tokenQuery = validate("query", z.object({ token: z.string().max(128).optional() }));
const guestToken = (c: Context) => c.req.header(ORDER_TOKEN_HEADER) ?? c.req.query("token") ?? null;
/** FR-R.4: multipart with a JSON "data" field and an optional "photo" file. */
async function readReturnRequest(c: Context) {
  const body = await c.req.parseBody().catch(() => {
    throw validationError({ data: [t("returns.server.badForm")] });
  });
  let data: unknown;
  try {
    data = JSON.parse(typeof body.data === "string" ? body.data : "");
  } catch {
    throw validationError({ data: [t("returns.server.badForm")] });
  }
  const parsed = returnRequestSchema.safeParse(data);
  if (!parsed.success) {
    const fields: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) (fields[String(issue.path[0] ?? "data")] ??= []).push(issue.message);
    throw validationError(fields);
  }
  const photo = body.photo instanceof File && body.photo.size > 0 ? { name: body.photo.name || "photo", data: new Uint8Array(await body.photo.arrayBuffer()) } : null;
  return { input: parsed.data, photo };
}

const requestMeta = (c: Context, userId?: string | null) => {
  const { fbp, fbc } = extractMetaCookies(c.req.header("cookie"));
  return {
    ipAddress: clientIpFromHeaders(c.req.raw.headers),
    userAgent: c.req.header("user-agent") ?? null,
    userId: userId ?? null,
    fbp,
    fbc,
    eventSourceUrl: c.req.header("referer") ?? null,
  };
};

// Mounted at "/checkout".
export const checkoutRoutes = new Hono()
  .post("/quote", validate("json", checkoutQuoteRequestSchema), async (c) => {
    const user = await getUserFromHeaders(c.req.raw.headers);
    return c.json(
      checkoutQuote(getDb(), c.req.valid("json"), Date.now(), { userId: user?.id ?? null }),
      200,
    );
  })
  .post(
    "/orders",
    rateLimit({ name: "checkout", limit: 10, windowMs: TEN_MINUTES }),
    validate("json", placeOrderRequestSchema),
    async (c) => {
      const user = await getUserFromHeaders(c.req.raw.headers);
      return c.json(placeOrder(getDb(), c.req.valid("json"), requestMeta(c, user?.id)), 201);
    },
  )
  // FR-P.3: the pay page's state, then pay online (again) or switch to COD.
  .get("/orders/:number/pay", numberParam, tokenQuery, async (c) => {
    const user = await getUserFromHeaders(c.req.raw.headers);
    c.header("Cache-Control", "private, no-store");
    return c.json(getPaymentPage(getDb(), c.req.valid("param").number, { token: guestToken(c), user }), 200);
  })
  .post(
    "/orders/:number/pay",
    rateLimit({ name: "pay", limit: 20, windowMs: TEN_MINUTES }),
    numberParam,
    validate("json", payOrderRequestSchema),
    async (c) => {
      const user = await getUserFromHeaders(c.req.raw.headers);
      return c.json(payOrder(getDb(), c.req.valid("param").number, { token: guestToken(c), user }, c.req.valid("json"), requestMeta(c, user?.id)), 200);
    },
  );

// Mounted at "/orders". Access by guest token (X-Order-Token / ?token=) OR authenticated owner.
export const orderRoutes = new Hono()
  .post(
    "/recent",
    rateLimit({ name: "orders-recent", limit: 30, windowMs: TEN_MINUTES }),
    validate("json", recentOrdersRequestSchema),
    (c) => c.json(recentOrders(getDb(), c.req.valid("json").orders), 200),
  )
  .post(
    "/lookup",
    rateLimit({ name: "lookup", limit: 10, windowMs: TEN_MINUTES }),
    validate("json", orderLookupRequestSchema),
    (c) => {
      const { orderNumber, phone } = c.req.valid("json");
      return c.json(lookupOrder(getDb(), orderNumber, phone), 200);
    },
  )
  .get("/:number/invoice.pdf", numberParam, tokenQuery, async (c) => {
    const db = getDb();
    const user = await getUserFromHeaders(c.req.raw.headers);
    const order = orderDetail(db, getOrderForViewer(db, c.req.valid("param").number, { token: guestToken(c), user }));
    const { renderInvoicePdf } = await import("../services/invoice");
    const pdf = await renderInvoicePdf(order, getSetting(db, "store.name"));
    return c.body(pdf as Uint8Array<ArrayBuffer>, 200, {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="zain-wear-invoice-${order.orderNumber}.pdf"`,
      "Cache-Control": "private, no-store",
    });
  })
  .get("/:number", numberParam, tokenQuery, async (c) => {
    const db = getDb();
    const user = await getUserFromHeaders(c.req.raw.headers);
    c.header("Cache-Control", "private, no-store");
    return c.json(orderDetail(db, getOrderForViewer(db, c.req.valid("param").number, { token: guestToken(c), user })), 200);
  })
  .post(
    "/:number/cancel",
    rateLimit({ name: "orders-cancel", limit: 10, windowMs: TEN_MINUTES }),
    numberParam,
    validate("json", cancelOrderRequestSchema),
    async (c) => {
    const user = await getUserFromHeaders(c.req.raw.headers);
    return c.json(
      cancelOrderForViewer(
        getDb(),
        c.req.valid("param").number,
        { token: guestToken(c), user },
        c.req.valid("json").reason,
        requestMeta(c, user?.id),
      ),
      200,
    );
  })
  .post(
    "/:number/returns",
    rateLimit({ name: "returns", limit: 10, windowMs: TEN_MINUTES }),
    bodyLimit({
      maxSize: RETURN_PHOTO_MAX_BYTES + 256 * 1024,
      onError: () => {
        throw new AppError(413, "UPLOAD_TOO_LARGE", t("returns.server.photoTooLarge"));
      },
    }),
    numberParam,
    async (c) => {
      const user = await getUserFromHeaders(c.req.raw.headers);
      const { input, photo } = await readReturnRequest(c);
      const result = await createReturnRequest(getDb(), c.req.valid("param").number, { token: guestToken(c), user }, input, photo, { ipAddress: clientIpFromHeaders(c.req.raw.headers) });
      return c.json(result, 201);
    },
  );

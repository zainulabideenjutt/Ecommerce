import { Hono } from "hono";
import { cartQuoteRequestSchema } from "@/shared/cart";
import { getDb } from "../db/client";
import { validate } from "../lib/validate";
import { quoteCart } from "../services/pricing";

// Public cart pricing endpoints (FR-5.1, FR-5.2, FR-5.4, FR-S.3, FR-T.1, NFR-15).
// Mounted at "/cart" on the /api Hono app.
export const cartRoutes = new Hono().post(
  "/quote",
  validate("json", cartQuoteRequestSchema),
  (c) => c.json(quoteCart(getDb(), c.req.valid("json")), 200),
);

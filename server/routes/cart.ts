import { Hono } from "hono";
import { z } from "zod";
import { cartItemPutSchema, cartMergeSchema, cartQuoteRequestSchema } from "@/shared/cart";
import { getUserFromHeaders, requireAuth, type AuthEnv } from "../auth/middleware";
import { getDb } from "../db/client";
import { validate } from "../lib/validate";
import {
  getCustomerCart,
  mergeCustomerCart,
  removeCustomerCartItem,
  setCustomerCartItem,
} from "../services/customer-cart";
import { quoteCart } from "../services/pricing";

const variantParam = validate("param", z.object({ variantId: z.coerce.number().int().positive() }));

// Public cart pricing (FR-5.2, FR-5.4, FR-S.3, FR-T.1, NFR-15) and the signed-in cart (FR-5.1).
// Mounted at "/cart" on the /api Hono app.
export const cartRoutes = new Hono<AuthEnv>().post(
  "/quote",
  validate("json", cartQuoteRequestSchema),
  async (c) => {
    const user = await getUserFromHeaders(c.req.raw.headers);
    return c.json(
      quoteCart(getDb(), c.req.valid("json"), Date.now(), {
        userId: user?.id ?? null,
        phone: user?.phoneNumber ?? null,
      }),
      200,
    );
  },
)
  .get("/", requireAuth, (c) => c.json(getCustomerCart(getDb(), c.get("user").id), 200))
  .post("/merge", requireAuth, validate("json", cartMergeSchema), (c) =>
    c.json(mergeCustomerCart(getDb(), c.get("user").id, c.req.valid("json")), 200),
  )
  .put("/items/:variantId", requireAuth, variantParam, validate("json", cartItemPutSchema), (c) =>
    c.json(
      setCustomerCartItem(getDb(), c.get("user").id, c.req.valid("param").variantId, c.req.valid("json").quantity),
      200,
    ),
  )
  .delete("/items/:variantId", requireAuth, variantParam, (c) =>
    c.json(removeCustomerCartItem(getDb(), c.get("user").id, c.req.valid("param").variantId), 200),
  );

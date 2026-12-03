import { Hono } from "hono";
import { z } from "zod";
import { contactInputSchema } from "@/shared/content";
import { getDb } from "../db/client";
import { clientIp, rateLimit } from "../lib/rate-limit";
import { validate } from "../lib/validate";
import { createContactMessage } from "../services/contact";
import { listPublicFaqs } from "../services/faqs";
import { getPublicPage } from "../services/pages";

// Public static pages, FAQs and the contact form (FR-11.1). Mounted at "/" on the /api app.

const TEN_MINUTES = 10 * 60 * 1000;

export const contentRoutes = new Hono()
  .get("/pages/:slug", validate("param", z.object({ slug: z.string().trim().min(1).max(100) })), (c) =>
    c.json(getPublicPage(getDb(), c.req.valid("param").slug), 200),
  )
  .get("/faqs", (c) => c.json({ faqs: listPublicFaqs(getDb()) }, 200))
  .post("/contact", rateLimit({ name: "contact", limit: 5, windowMs: TEN_MINUTES }), validate("json", contactInputSchema), (c) => {
    createContactMessage(getDb(), c.req.valid("json"), { ipAddress: clientIp(c) });
    return c.json({ ok: true as const }, 201);
  });

import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { t } from "@/i18n";
import { ONLINE_PAYMENT_METHODS, type GatewayForm, type OnlinePaymentMethod } from "@/shared/payments";
import { getDb } from "../db/client";
import { AppError } from "../lib/errors";
import { rateLimit } from "../lib/rate-limit";
import { validate } from "../lib/validate";
import { getGateway, InvalidGatewayResponse } from "../payments";
import { applyVerdict, gatewayReturnUrl, orderNumberForRef } from "../services/payments";

// Mounted at "/payments". Gateways post here from their own domain, so these routes skip csrf()
// (server/app.ts); nothing here is trusted until the gateway class verifies it (FR-P.2).

const gatewayParam = validate("param", z.object({ gateway: z.enum(ONLINE_PAYMENT_METHODS) }));

/** Query string plus any form or JSON body, as flat strings. */
async function readParams(c: Context): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const [k, v] of new URL(c.req.url).searchParams) out[k] = v;
  if (c.req.method === "POST") {
    const type = c.req.header("content-type") ?? "";
    if (type.includes("application/json")) {
      const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
      for (const [k, v] of Object.entries(body)) if (v !== null && typeof v !== "object") out[k] = String(v);
    } else {
      const body = await c.req.parseBody().catch(() => ({}) as Record<string, unknown>);
      for (const [k, v] of Object.entries(body)) if (typeof v === "string") out[k] = v;
    }
  }
  return out;
}

const escapeHtml = (v: string) => v.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

/** A page that posts itself on to the gateway (Easypaisa's Confirm step); the button covers no-JS. */
export function autoPostPage(form: GatewayForm, label: string): string {
  const inputs = Object.entries(form.fields)
    .map(([k, v]) => `<input type="hidden" name="${escapeHtml(k)}" value="${escapeHtml(v)}">`)
    .join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escapeHtml(label)}</title></head><body style="font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0"><form id="f" method="post" action="${escapeHtml(form.action)}">${inputs}<p>${escapeHtml(label)}</p><button type="submit" style="min-height:44px;padding:0 20px">Continue</button></form><script>document.getElementById("f").submit()</script></body></html>`;
}

const payPage = (number: string | null, result: string) =>
  number ? `/checkout/pay/${encodeURIComponent(number)}?result=${result}` : "/";

const TEN_MINUTES = 10 * 60 * 1000;
const paymentBodyLimit = bodyLimit({
  maxSize: 256 * 1024,
  onError: () => {
    throw new AppError(413, "BODY_TOO_LARGE", t("errors.tooLarge"));
  },
});

export const paymentRoutes = new Hono()
  .use("*", paymentBodyLimit)
  // Browser return from the gateway: verify, record, then show the order's pay page.
  .on(["GET", "POST"], "/:gateway/return", rateLimit({ name: "payment-return", limit: 60, windowMs: TEN_MINUTES }), gatewayParam, async (c) => {
    const db = getDb();
    const method = c.req.valid("param").gateway as OnlinePaymentMethod;
    const gateway = getGateway(db, method);
    const params = await readParams(c);
    if (!gateway) return c.redirect("/", 303);
    // For Easypaisa (whose return triggers an outbound inquiry), reject unknown refs before calling the gateway.
    if (method === "easypaisa" && !params.auth_token) {
      const ref = gateway.claimedRef(params);
      if (ref && !orderNumberForRef(db, method, ref)) {
        return c.redirect("/", 303);
      }
    }
    try {
      const outcome = await gateway.handleReturn(params, gatewayReturnUrl(method));
      if (outcome.kind === "continue") {
        c.header("Cache-Control", "no-store");
        return c.html(autoPostPage(outcome.form, "Taking you back to Easypaisa…"));
      }
      const applied = applyVerdict(db, method, outcome.verdict);
      return c.redirect(payPage(applied?.orderNumber ?? null, applied?.result ?? "error"), 303);
    } catch (err) {
      if (!(err instanceof InvalidGatewayResponse)) throw err;
      console.warn(`[payments] rejected ${method} return: ${err.message}`);
      return c.redirect(payPage(orderNumberForRef(db, method, gateway.claimedRef(params)), "error"), 303);
    }
  })
  // Server-to-server notification (IPN). Safe to repeat: applyVerdict is idempotent.
  .on(["GET", "POST"], "/:gateway/callback", rateLimit({ name: "payment-callback", limit: 60, windowMs: TEN_MINUTES }), gatewayParam, async (c) => {
    const db = getDb();
    const method = c.req.valid("param").gateway as OnlinePaymentMethod;
    const gateway = getGateway(db, method);
    if (!gateway) return c.json({ error: { code: "GATEWAY_DISABLED", message: "This payment method is not set up." } }, 404);
    const params = await readParams(c);
    // Avoid outbound Easypaisa inquiry calls for forged/unknown references.
    if (method === "easypaisa") {
      const ref = gateway.claimedRef(params);
      if (ref && !orderNumberForRef(db, method, ref)) {
        return c.json({ error: { code: "UNKNOWN_REFERENCE", message: "Unknown payment reference." } }, 404);
      }
    }
    try {
      const verdict = await gateway.handleCallback(params);
      const applied = applyVerdict(db, method, verdict);
      if (!applied) return c.json({ error: { code: "UNKNOWN_REFERENCE", message: "Unknown payment reference." } }, 404);
      return c.json({ ok: true, result: applied.result, pp_ResponseCode: "000", pp_ResponseMessage: "Received" }, 200);
    } catch (err) {
      if (!(err instanceof InvalidGatewayResponse)) throw err;
      console.warn(`[payments] rejected ${method} callback: ${err.message}`);
      return c.json({ error: { code: "INVALID_SIGNATURE", message: "The payment notification could not be verified." } }, 400);
    }
  });

import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { csrf } from "hono/csrf";
import { secureHeaders } from "hono/secure-headers";
import { t } from "@/i18n";
import { getAuth } from "./auth";
import { withTrustedIp } from "./lib/client-ip";
import { AppError, handleError, handleNotFound } from "./lib/errors";
import { trustedOrigins } from "./lib/origins";
import { adminRoutes } from "./routes/admin";
import { authExtrasRoutes } from "./routes/auth-extras";
import { cartRoutes } from "./routes/cart";
import { contentRoutes } from "./routes/content";
import { healthRoutes } from "./routes/health";
import { meRoutes } from "./routes/me";
import { checkoutRoutes, orderRoutes } from "./routes/orders";
import { storeRoutes } from "./routes/store";
import { paymentRoutes } from "./routes/payments";
import { pushRoutes } from "./routes/push";
import { reviewRoutes } from "./routes/reviews";
import { storefrontRoutes } from "./routes/storefront";

const jsonLimit = bodyLimit({
  maxSize: 1024 * 1024,
  onError: () => {
    throw new AppError(413, "BODY_TOO_LARGE", t("errors.tooLarge"));
  },
});

/**
 * The API. All business rules live behind these routes (NFR-15).
 * Mounted by app/api/[[...route]]/route.ts.
 * Routes are chained so the RPC client sees their types (hono.dev/docs/guides/rpc).
 */
const app = new Hono()
  .basePath("/api")
  .use(secureHeaders())
  // Form-style posts (multipart photo uploads) must come from our own site. Checked against the
  // configured origins, not the request URL, which is http:// behind a TLS proxy.
  // Gateway returns/callbacks (/api/payments/*) are cross-site posts from JazzCash/Easypaisa: they skip
  // csrf() and are trusted only after the gateway class verifies them (FR-P.2).
  .use((c, next) =>
    c.req.path.startsWith("/api/payments/") ? next() : csrf({ origin: (origin) => trustedOrigins().includes(origin) })(c, next),
  )
  // A huge JSON or form body would fill the server's memory. Photo and CSV uploads are multipart and
  // have their own, larger limits on their routes.
  .use((c, next) => (c.req.header("content-type")?.startsWith("multipart/form-data") ? next() : jsonLimit(c, next)))
  // Better Auth (www.better-auth.com/docs/integrations/hono): sign-in, sign-out, session.
  // Raw Better Auth admin endpoints (/api/auth/admin/*) are blocked over HTTP so all team/user
  // management goes through /api/admin/users with audit logging and LAST_ADMIN/self-edit guards.
  .route("/auth", authExtrasRoutes)
  .all("/auth/admin", () => {
    throw new AppError(404, "NOT_FOUND", t("errors.notFound"));
  })
  .all("/auth/admin/*", () => {
    throw new AppError(404, "NOT_FOUND", t("errors.notFound"));
  })
  .all("/auth/*", (c) => getAuth().handler(withTrustedIp(c.req.raw)))
  .route("/health", healthRoutes)
  .route("/me", meRoutes)
  .route("/store", storeRoutes)
  .route("/cart", cartRoutes)
  .route("/checkout", checkoutRoutes)
  .route("/orders", orderRoutes)
  .route("/payments", paymentRoutes)
  .route("/push", pushRoutes)
  .route("/admin", adminRoutes)
  .route("/", contentRoutes)
  .route("/", reviewRoutes)
  .route("/", storefrontRoutes);

app.onError(handleError);
app.notFound(handleNotFound);

/** Type of the whole API, for the Hono RPC client (client/rpc.ts). */
export type AppType = typeof app;

export { app };

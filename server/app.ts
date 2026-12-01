import { Hono } from "hono";
import { csrf } from "hono/csrf";
import { secureHeaders } from "hono/secure-headers";
import { getAuth } from "./auth";
import { handleError, handleNotFound } from "./lib/errors";
import { adminRoutes } from "./routes/admin";
import { healthRoutes } from "./routes/health";
import { storeRoutes } from "./routes/store";

/**
 * The API. All business rules live behind these routes (NFR-15).
 * Mounted by app/api/[[...route]]/route.ts.
 * Routes are chained so the RPC client sees their types (hono.dev/docs/guides/rpc).
 */
const app = new Hono()
  .basePath("/api")
  .use(secureHeaders())
  .use(csrf())
  // Better Auth (www.better-auth.com/docs/integrations/hono): sign-in, sign-out, session.
  .all("/auth/*", (c) => getAuth().handler(c.req.raw))
  .route("/health", healthRoutes)
  .route("/store", storeRoutes)
  .route("/admin", adminRoutes);

app.onError(handleError);
app.notFound(handleNotFound);

/** Type of the whole API, for the Hono RPC client (client/rpc.ts). */
export type AppType = typeof app;

export { app };

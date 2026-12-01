import { drizzleAdapter } from "@better-auth/drizzle-adapter/relations-v2";
import { hash, verify } from "@node-rs/argon2";
import { betterAuth } from "better-auth";
import { admin } from "better-auth/plugins";
import { getDb, type DB } from "../db/client";
import * as schema from "../db/schema";
import { env } from "../lib/env";
import { consumeRateLimit } from "../lib/rate-limit";
import { eq } from "drizzle-orm";
import { user as userTable } from "../db/schema";
import { logActivity } from "../services/activity-log";
import { ac, isStaffRole, roles } from "./permissions";

// Better Auth (www.better-auth.com/docs): email + password, admin plugin roles,
// argon2id password hashes (NFR-6), login rate limit stored in SQLite (NFR-7).
export function createAuth(db: DB) {
  const { appUrl, nodeEnv } = env();
  return betterAuth({
    appName: "Zain Wear",
    baseURL: process.env.BETTER_AUTH_URL ?? appUrl,
    secret: process.env.BETTER_AUTH_SECRET,
    // Extra origins (comma-separated), e.g. the LAN URL used to test on a phone during development.
    trustedOrigins: [
      process.env.BETTER_AUTH_URL ?? appUrl,
      ...(process.env.BETTER_AUTH_TRUSTED_ORIGINS ?? "").split(",").map((o) => o.trim()).filter(Boolean),
    ],
    database: drizzleAdapter(db, { provider: "sqlite", schema }),
    emailAndPassword: {
      enabled: true,
      // Admin and staff accounts are created by an admin. Customer sign-up opens in Phase 10.
      disableSignUp: true,
      minPasswordLength: 10,
      maxPasswordLength: 128,
      password: {
        hash: (password) => hash(password),
        verify: ({ hash: stored, password }) => verify(stored, password),
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
    },
    databaseHooks: {
      session: {
        create: {
          // FR-A8.2: record every Admin/Staff sign-in.
          after: async (session) => {
            const u = db.select().from(userTable).where(eq(userTable.id, session.userId)).get();
            if (!u || !isStaffRole(u.role)) return;
            logActivity(db, { id: u.id, name: u.name }, {
              action: "auth.sign_in",
              entityType: "user",
              entityId: u.id,
              ipAddress: session.ipAddress ?? null,
            });
          },
        },
      },
    },
    plugins: [
      admin({
        ac,
        roles,
        defaultRole: "customer",
        bannedUserMessage: "This account has been disabled. Contact the store admin.",
      }),
    ],
    rateLimit: {
      enabled: nodeEnv !== "test" || process.env.AUTH_RATE_LIMIT === "on",
      window: 60,
      max: 100,
      customRules: {
        "/sign-in/email": { window: 60, max: 5 },
      },
      customStorage: {
        consume: async (key, rule) => {
          const result = consumeRateLimit(db, `auth:${key}`, rule.max, rule.window * 1000);
          return {
            allowed: result.allowed,
            retryAfter: result.allowed ? null : Math.max(1, Math.ceil((result.resetAt - Date.now()) / 1000)),
          };
        },
      },
    },
    advanced: {
      useSecureCookies: nodeEnv === "production",
      // Better Auth skips its origin/CSRF check under test runners by default; keep it on
      // everywhere so tests exercise the same protection as production (NFR-7).
      disableOriginCheck: false,
      disableCSRFCheck: false,
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;
export type AuthSession = Auth["$Infer"]["Session"];

const instances = new WeakMap<DB, Auth>();

// One auth instance per database connection (tests swap the connection).
export function getAuth(): Auth {
  const db = getDb();
  let auth = instances.get(db);
  if (!auth) {
    auth = createAuth(db);
    instances.set(db, auth);
  }
  return auth;
}

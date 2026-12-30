import { drizzleAdapter } from "@better-auth/drizzle-adapter/relations-v2";
import { betterAuth } from "better-auth";
import { hashPassword, verifyPassword } from "../lib/password";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { admin, phoneNumber } from "better-auth/plugins";
import { eq } from "drizzle-orm";
import { normalizePkMobile } from "@/shared/phone";
import { TEAM_PROFILE_MESSAGE } from "@/shared/staff-profile";
import { isPlaceholderEmail } from "@/shared/placeholder-email";
import { getDb, type DB } from "../db/client";
import * as schema from "../db/schema";
import { user as userTable } from "../db/schema";
import { env } from "../lib/env";
import { consumeRateLimit } from "../lib/rate-limit";
import { trustedOrigins } from "../lib/origins";
import { getQueue } from "../queue";
import { drainSoon } from "../queue/drain";
import { logActivity } from "../services/activity-log";
import { recordDevOtp, recordDevResetToken, type NotifySendPayload } from "../services/whatsapp";
import { ac, isStaffRole, roles } from "./permissions";

export function googleCredentials(): { clientId: string; clientSecret: string } | null {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

/** Codes expire in 5 minutes: after the fourth try a retry would deliver a dead code. */
const OTP_ATTEMPTS = 4;

// Self-service account endpoints team accounts may not use (see hooks.before below).
const TEAM_BLOCKED_PATHS = new Set([
  "/update-user",
  "/change-email",
  "/change-password",
  "/set-password",
  "/delete-user",
  "/phone-number/send-otp",
  "/phone-number/verify",
]);

// Better Auth (www.better-auth.com/docs): email + password, phoneNumber (WhatsApp OTP),
// admin plugin roles, argon2id password hashes (NFR-6), login rate limit stored in SQLite (NFR-7).
export function createAuth(db: DB) {
  const { appUrl, nodeEnv } = env();
  const authSecret = process.env.BETTER_AUTH_SECRET;
  if (nodeEnv === "production" && (!authSecret || authSecret.length < 32)) {
    throw new Error("BETTER_AUTH_SECRET must be set to at least 32 characters in production.");
  }
  return betterAuth({
    appName: "TotBay",
    baseURL: process.env.BETTER_AUTH_URL ?? appUrl,
    secret: authSecret,
    // Extra origins (comma-separated), e.g. the LAN URL used to test on a phone during development.
    trustedOrigins: trustedOrigins(),
    database: drizzleAdapter(db, { provider: "sqlite", schema }),
    emailAndPassword: {
      enabled: true,
      disableSignUp: false,
      minPasswordLength: 10,
      maxPasswordLength: 128,
      // A reset (email link or WhatsApp OTP) signs out every older session.
      revokeSessionsOnPasswordReset: true,
      resetPasswordTokenExpiresIn: 600,
      password: {
        hash: (password) => hashPassword(password),
        verify: ({ hash: stored, password }) => verifyPassword(stored, password),
      },
      sendResetPassword: async ({ user: u, url, token }) => {
        if (isPlaceholderEmail(u.email)) return;
        recordDevResetToken(u.email, { url, token });
        await getQueue().enqueue<NotifySendPayload>("notify.send", {
          channel: "email",
          event: "password_reset",
          to: u.email,
          subject: "Reset your TotBay password",
          body: `Reset your TotBay password using this link (expires in 10 minutes): ${url}`,
        });
        drainSoon();
      },
    },
    // FR-7.1: optional Google sign-in, on only when both keys are set (better-auth.com/docs/authentication/google).
    socialProviders: googleCredentials() ? { google: googleCredentials()! } : {},
    session: {
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
    },
    // FR-A8.4: team accounts (admin/staff) change their own details only through
    // /api/admin/profile, where the rules are checked and every change is logged.
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (!TEAM_BLOCKED_PATHS.has(ctx.path)) return;
        const current = await getSessionFromCtx(ctx).catch(() => null);
        if (current && isStaffRole(current.user.role as string | undefined)) {
          throw new APIError("FORBIDDEN", { message: TEAM_PROFILE_MESSAGE });
        }
      }),
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user, ctx) => {
            // Defense-in-depth: only /admin/create-user (or internal admin seed/createUser)
            // may create admin/staff accounts. All public sign-ups are forced to "customer".
            if (ctx?.path && ctx.path !== "/admin/create-user") {
              return { data: { ...user, role: "customer" } };
            }
            return { data: user };
          },
        },
        update: {
          before: async (data, ctx) => {
            // Defense-in-depth: non-admin auth endpoints can never alter role or ban fields.
            if (ctx?.path && !ctx.path.startsWith("/admin/")) {
              const sanitized = { ...data } as Record<string, unknown>;
              delete sanitized.role;
              delete sanitized.banned;
              delete sanitized.banReason;
              delete sanitized.banExpires;
              return { data: sanitized };
            }
            return { data };
          },
        },
      },
      session: {
        create: {
          before: async (session) => {
            // Defense-in-depth: block session creation for banned users across every auth flow
            // (email, OAuth, and direct phone OTP endpoints).
            const u = db
              .select({ banned: userTable.banned })
              .from(userTable)
              .where(eq(userTable.id, session.userId))
              .get();
            if (u?.banned) {
              throw new APIError("FORBIDDEN", {
                message: "This account has been disabled. Contact the store admin.",
              });
            }
            return { data: session };
          },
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
      phoneNumber({
        otpLength: 6,
        expiresIn: 300,
        allowedAttempts: 5,
        phoneNumberValidator: (value) => normalizePkMobile(value) !== null,
        sendOTP: async ({ phoneNumber: phone, code }) => {
          recordDevOtp(phone, code);
          await getQueue().enqueue<NotifySendPayload>("notify.send", {
            channel: "whatsapp",
            event: "otp",
            to: phone,
            template: "otp_verify",
            params: { code },
            body: `Your TotBay verification code is ${code}. It expires in 5 minutes.`,
          }, { maxAttempts: OTP_ATTEMPTS });
          drainSoon();
        },
        sendPasswordResetOTP: async ({ phoneNumber: phone, code }) => {
          recordDevOtp(phone, code);
          await getQueue().enqueue<NotifySendPayload>("notify.send", {
            channel: "whatsapp",
            event: "password_reset_otp",
            to: phone,
            template: "otp_reset",
            params: { code },
            body: `Your TotBay password reset code is ${code}. It expires in 5 minutes.`,
          }, { maxAttempts: OTP_ATTEMPTS });
          drainSoon();
        },
      }),
    ],
    rateLimit: {
      enabled: nodeEnv !== "test" || process.env.AUTH_RATE_LIMIT === "on",
      window: 60,
      max: 100,
      customRules: {
        "/sign-in/email": { window: 60, max: 5 },
        "/sign-up/email": { window: 60, max: 5 },
        "/request-password-reset": { window: 600, max: 5 },
        "/reset-password": { window: 600, max: 5 },
        "/phone-number/send-otp": { window: 600, max: 5 },
        "/phone-number/verify": { window: 600, max: 10 },
        "/sign-in/phone-number": { window: 60, max: 5 },
        "/phone-number/request-password-reset": { window: 600, max: 5 },
        "/phone-number/reset-password": { window: 600, max: 5 },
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
      useSecureCookies: nodeEnv === "production" || appUrl.startsWith("https://"),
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

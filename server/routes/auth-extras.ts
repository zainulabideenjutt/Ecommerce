import { randomUUID } from "node:crypto";
import { and, eq, ne } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { z } from "zod";
import { t } from "@/i18n";
import { normalizePkMobile, pkMobileSchema } from "@/shared/phone";
import { isPlaceholderEmail, placeholderEmail } from "@/shared/placeholder-email";
import { getAuth } from "../auth";
import { getDb } from "../db/client";
import { user } from "../db/schema";
import { withTrustedIp } from "../lib/client-ip";
import { AppError, conflict, errorBody, forbidden, validationError } from "../lib/errors";
import { consumeRateLimit, rateLimit } from "../lib/rate-limit";
import { validate } from "../lib/validate";

const TEN_MINUTES = 10 * 60 * 1000;

const optionalEmail = z.preprocess(
  (v) => (typeof v === "string" ? v.trim().toLowerCase() || undefined : (v ?? undefined)),
  z
    .email("Enter a valid email address.")
    .max(120)
    .refine((v) => !isPlaceholderEmail(v), "Enter a valid email address.")
    .optional(),
);

const signUpEmailSchema = z.object({
  name: z.string().trim().min(2, "Enter your full name.").max(80, "Keep your name under 80 characters."),
  email: optionalEmail,
  password: z
    .string()
    .min(10, "Password must be at least 10 characters.")
    .max(128, "Password must be at most 128 characters."),
  phoneNumber: z.string().trim().optional().nullable(),
});

const phoneOtpSendSchema = z.object({
  phoneNumber: pkMobileSchema,
  purpose: z.enum(["verify", "reset"]).default("verify"),
});

const phoneOtpVerifySchema = z.object({
  phoneNumber: pkMobileSchema,
  code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit verification code."),
  updatePhoneNumber: z.boolean().optional(),
  disableSession: z.boolean().optional(),
});

const forgotPasswordSchema = z.object({
  identifier: z.string().trim().min(1, "Enter your email address or mobile number.").max(120),
});

const plainEmailSchema = z.string().trim().toLowerCase().pipe(z.email().max(120));

function buildForwardedRequest(c: Context, targetPathname: string, payload: unknown): Request {
  const url = new URL(c.req.url);
  url.pathname = targetPathname;
  const headers = new Headers(c.req.raw.headers);
  headers.delete("content-length");
  headers.set("content-type", "application/json");
  return withTrustedIp(
    new Request(url.toString(), {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    }),
  );
}

function copyResponseWithBody(res: Response, bodyText: string): Response {
  const headers = new Headers(res.headers);
  headers.delete("content-length");
  headers.set("content-type", "application/json; charset=utf-8");
  return new Response(bodyText, { status: res.status, headers });
}

async function forwardAndNormalizeError(c: Context, targetPathname: string, payload: unknown): Promise<Response> {
  const res = await getAuth().handler(buildForwardedRequest(c, targetPathname, payload));
  if (res.ok) return res;
  const text = await res.text();
  try {
    const parsed = JSON.parse(text) as { code?: string; message?: string; error?: { code?: string; message?: string } };
    if (parsed.error?.code && parsed.error?.message) {
      return copyResponseWithBody(res, JSON.stringify(parsed));
    }
    const code = parsed.code ?? "AUTH_ERROR";
    const message = parsed.message ?? t("errors.internal");
    return copyResponseWithBody(res, JSON.stringify(errorBody(code, message)));
  } catch {
    return copyResponseWithBody(res, JSON.stringify(errorBody("AUTH_ERROR", text || t("errors.internal"))));
  }
}

const SENDS_OTP = new Set([
  "/api/auth/phone-number/send-otp",
  "/api/auth/phone-number/request-password-reset",
]);

// NFR-7: the per-number OTP limit covers every endpoint that sends one.
function otpLimitResponse(c: Context, phoneNumber: string): Response | null {
  const limit = consumeRateLimit(getDb(), `phone-otp-send:phone:${phoneNumber}`, 5, TEN_MINUTES);
  if (limit.allowed) return null;
  const seconds = Math.max(1, Math.ceil((limit.resetAt - Date.now()) / 1000));
  c.header("Retry-After", String(seconds));
  return c.json(errorBody("RATE_LIMITED", t("errors.rateLimited", { seconds })), 429);
}

async function normalizePhoneAndForward(c: Context, targetPathname: string): Promise<Response> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw validationError({ body: ["Invalid JSON request body."] });
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw validationError({ body: ["Invalid JSON request body."] });
  }
  const body = { ...(raw as Record<string, unknown>) };
  if (typeof body.phoneNumber === "string") {
    const normalized = normalizePkMobile(body.phoneNumber);
    if (!normalized) {
      throw validationError({
        phoneNumber: ["Enter a valid Pakistani mobile number, e.g. +92 300 1234567"],
      });
    }
    body.phoneNumber = normalized;
    if (SENDS_OTP.has(targetPathname)) {
      const limited = otpLimitResponse(c, normalized);
      if (limited) return limited;
    }
  }
  return getAuth().handler(buildForwardedRequest(c, targetPathname, body));
}

// Mounted at "/auth" in server/app.ts BEFORE `.all("/auth/*", ...)`.
export const authExtrasRoutes = new Hono()
  .post(
    "/sign-up/email",
    rateLimit({ name: "sign-up", limit: 10, windowMs: TEN_MINUTES }),
    async (c) => {
    let raw: unknown;
    try {
      raw = await c.req.json();
    } catch {
      throw validationError({ body: ["Invalid JSON request body."] });
    }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw validationError({ body: ["Invalid JSON request body."] });
    }
    const record = raw as Record<string, unknown>;
    // Block any public role self-elevation attempt explicitly with 403.
    if (record.role !== undefined && record.role !== "customer") {
      throw forbidden(t("errors.forbidden"));
    }

    const parsed = signUpEmailSchema.safeParse(record);
    if (!parsed.success) {
      const fields: Record<string, string[]> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path.length ? String(issue.path.join(".")) : "_";
        (fields[key] ??= []).push(issue.message);
      }
      throw validationError(fields);
    }

    const { name, password, phoneNumber } = parsed.data;
    let normalizedPhone: string | null = null;
    if (phoneNumber && phoneNumber.length > 0) {
      const n = normalizePkMobile(phoneNumber);
      if (!n) {
        throw validationError({
          phoneNumber: ["Enter a valid Pakistani mobile number, e.g. +92 300 1234567"],
        });
      }
      normalizedPhone = n;
    }

    // FR-7.1: email or mobile number.
    if (!parsed.data.email && !normalizedPhone) {
      throw validationError({ email: [t("auth.error.emailOrPhone")] });
    }
    const email = parsed.data.email ?? placeholderEmail(randomUUID());

    const db = getDb();
    const emailTaken = db.select({ id: user.id }).from(user).where(eq(user.email, email)).get();
    if (emailTaken) {
      throw conflict("EMAIL_TAKEN", t("auth.error.emailTaken"), { email: [t("auth.error.emailTaken")] });
    }

    if (normalizedPhone) {
      const phoneTaken = db
        .select({ id: user.id })
        .from(user)
        .where(eq(user.phoneNumber, normalizedPhone))
        .get();
      if (phoneTaken) {
        throw conflict("PHONE_TAKEN", t("auth.error.phoneTaken"), {
          phoneNumber: [t("auth.error.phoneTaken")],
        });
      }
    }

    const res = await getAuth().handler(
      buildForwardedRequest(c, "/api/auth/sign-up/email", { name, email, password }),
    );
    if (!res.ok) {
      return res;
    }

    const data = (await res.json()) as {
      token: string | null;
      user: Record<string, unknown> & { id: string };
    };

    if (normalizedPhone) {
      db.update(user)
        .set({ phoneNumber: normalizedPhone, phoneNumberVerified: false })
        .where(eq(user.id, data.user.id))
        .run();
      data.user.phoneNumber = normalizedPhone;
      data.user.phoneNumberVerified = false;
    } else {
      data.user.phoneNumber = data.user.phoneNumber ?? null;
      data.user.phoneNumberVerified = Boolean(data.user.phoneNumberVerified);
    }

    return copyResponseWithBody(res, JSON.stringify(data));
  })

  .post(
    "/forgot-password",
    rateLimit({ name: "forgot-password-ip", limit: 5, windowMs: TEN_MINUTES }),
    validate("json", forgotPasswordSchema),
    async (c) => {
      const { identifier } = c.req.valid("json");
      const db = getDb();

      const emailParsed = plainEmailSchema.safeParse(identifier);
      const normalizedPhone = emailParsed.success ? null : normalizePkMobile(identifier);

      if (!emailParsed.success && !normalizedPhone) {
        throw validationError({
          identifier: ["Enter a valid email address or Pakistani mobile number (03XX XXXXXXX)."],
        });
      }

      const rateKey = emailParsed.success ? `email:${emailParsed.data}` : `phone:${normalizedPhone}`;
      const idLimit = consumeRateLimit(db, `forgot-password:${rateKey}`, 3, TEN_MINUTES);
      if (!idLimit.allowed) {
        const retryAfter = Math.max(1, Math.ceil((idLimit.resetAt - Date.now()) / 1000));
        c.header("Retry-After", String(retryAfter));
        return c.json(errorBody("RATE_LIMITED", t("errors.rateLimited")), 429);
      }

      let targetEmail: string | null = emailParsed.success ? emailParsed.data : null;
      if (!targetEmail && normalizedPhone) {
        const matched = db
          .select({ email: user.email })
          .from(user)
          .where(eq(user.phoneNumber, normalizedPhone))
          .get();
        if (matched?.email && !isPlaceholderEmail(matched.email)) {
          targetEmail = matched.email;
        }
      }

      if (targetEmail && !isPlaceholderEmail(targetEmail)) {
        const res = await forwardAndNormalizeError(c, "/api/auth/request-password-reset", {
          email: targetEmail,
          redirectTo: "/account/forgot-password",
        });
        if (!res.ok && res.status === 429) return res;
      }

      return c.json({ ok: true, expiresInMinutes: 10 });
    },
  )

  .post(
    "/phone-otp/send",
    rateLimit({ name: "phone-otp-send-ip", limit: 5, windowMs: TEN_MINUTES }),
    validate("json", phoneOtpSendSchema),
    async (c) => {
      const { phoneNumber, purpose } = c.req.valid("json");
      const limited = otpLimitResponse(c, phoneNumber);
      if (limited) return limited;

      const targetPath =
        purpose === "reset"
          ? "/api/auth/phone-number/request-password-reset"
          : "/api/auth/phone-number/send-otp";
      const res = await forwardAndNormalizeError(c, targetPath, { phoneNumber });
      if (!res.ok) return res;

      return copyResponseWithBody(
        res,
        JSON.stringify({ ok: true, phoneNumber, expiresIn: 300 }),
      );
    },
  )

  .post(
    "/phone-otp/verify",
    rateLimit({ name: "phone-otp-verify-ip", limit: 10, windowMs: TEN_MINUTES }),
    validate("json", phoneOtpVerifySchema),
    async (c) => {
      const { phoneNumber, code, updatePhoneNumber, disableSession } = c.req.valid("json");
      const db = getDb();
      const session = await getAuth().api.getSession({ headers: c.req.raw.headers });

      if (updatePhoneNumber) {
        if (!session?.user) {
          throw new AppError(401, "UNAUTHENTICATED", "Please sign in to continue.");
        }
        const conflictUser = db
          .select({ id: user.id })
          .from(user)
          .where(and(eq(user.phoneNumber, phoneNumber), ne(user.id, session.user.id)))
          .get();
        if (conflictUser) {
          throw conflict("PHONE_TAKEN", t("auth.error.phoneTaken"), {
            phoneNumber: [t("auth.error.phoneTaken")],
          });
        }

        // Better Auth throws PHONE_NUMBER_EXIST if updatePhoneNumber=true when the user already has that same number.
        const sameAsCurrent = session.user.phoneNumber === phoneNumber;
        return forwardAndNormalizeError(c, "/api/auth/phone-number/verify", {
          phoneNumber,
          code,
          updatePhoneNumber: !sameAsCurrent,
          disableSession: true,
        });
      }

      const existingUser = db
        .select({ id: user.id, banned: user.banned })
        .from(user)
        .where(eq(user.phoneNumber, phoneNumber))
        .get();
      if (existingUser?.banned) {
        throw forbidden(t("auth.error.banned"));
      }

      return forwardAndNormalizeError(c, "/api/auth/phone-number/verify", {
        phoneNumber,
        code,
        disableSession: disableSession ?? Boolean(session?.user),
      });
    },
  )

  // Normalize 03XX... -> +923XXXXXXXXX on direct Better Auth phone endpoints as well.
  .post("/phone-number/send-otp", (c) => normalizePhoneAndForward(c, "/api/auth/phone-number/send-otp"))
  .post("/phone-number/verify", (c) => normalizePhoneAndForward(c, "/api/auth/phone-number/verify"))
  .post("/phone-number/request-password-reset", (c) =>
    normalizePhoneAndForward(c, "/api/auth/phone-number/request-password-reset"),
  )
  .post("/phone-number/reset-password", (c) =>
    normalizePhoneAndForward(c, "/api/auth/phone-number/reset-password"),
  )
  .post("/sign-in/phone-number", (c) => normalizePhoneAndForward(c, "/api/auth/sign-in/phone-number"));

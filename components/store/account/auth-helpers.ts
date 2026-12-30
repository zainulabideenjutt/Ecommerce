import type { QueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { authClient } from "@/client/auth-client";
import { clearGuestWishlist, getGuestWishlistItems } from "@/client/wishlist-store";
import { t } from "@/i18n";
import { normalizePkMobile, pkMobileSchema } from "@/shared/phone";
import { isAdminPath, resolveAdminRedirect, safeRedirectPath } from "@/shared/safe-redirect";

const AUTH_LOOP_PATHS = new Set([
  "/account/login",
  "/account/register",
  "/account/forgot-password",
  "/account/verify-phone",
  "/admin/login",
]);

/** Customer return path after sign-in; anything unsafe, or a sign-in page itself, falls back to "/account". */
export function resolveSafeRedirect(next?: string | null, redirect?: string | null): string {
  return safeRedirectPath(next ?? redirect, { fallback: "/account", loopPaths: [...AUTH_LOOP_PATHS] });
}

export function getRawNextParam(searchParams: Record<string, string | string[] | undefined>): string | undefined {
  const pick = (key: string): string | undefined => {
    const val = searchParams[key];
    return Array.isArray(val) ? val[0] : val;
  };
  return pick("next") ?? pick("redirect");
}

export function getAuthNextUrl(searchParams: Record<string, string | string[] | undefined>): string {
  const pick = (key: string): string | undefined => {
    const val = searchParams[key];
    return Array.isArray(val) ? val[0] : val;
  };
  return resolveSafeRedirect(pick("next"), pick("redirect"));
}

/**
 * Role-aware return path after sign-in:
 * - Admin/staff land on `/admin` or the safe `/admin/...` deep-link.
 * - Customers land on a safe non-admin path (e.g. `/checkout` or `/account/orders`), falling back to `/account`.
 */
export function resolvePostSignInRedirect(role: string | null | undefined, rawNext?: string | null): string {
  if (role === "admin" || role === "staff") {
    return resolveAdminRedirect(rawNext);
  }
  const candidate = resolveSafeRedirect(rawNext);
  return isAdminPath(candidate) ? "/account" : candidate;
}

export function toPkLocalDisplay(phone: string | null | undefined): string {
  if (!phone) return "";
  const trimmed = phone.trim();
  if (trimmed.startsWith("+92")) return trimmed.slice(3);
  return trimmed;
}

const emailFieldSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email("Enter a valid email address.").max(120));

export const signInEmailSchema = z.object({
  email: emailFieldSchema,
  password: z.string().min(1, "Enter your password.").max(128),
});

export const signInPhoneSchema = z.object({
  phoneNumber: pkMobileSchema,
  password: z.string().min(1, "Enter your password.").max(128),
});

export const signUpSchema = z
  .object({
    name: z.string().trim().min(2, t("checkout.error.name")).max(80, "Keep your name under 80 characters."),
    email: z.union([z.string().trim().length(0), emailFieldSchema]).optional().default(""),
    phoneNumber: z
      .string()
      .trim()
      .optional()
      .default("")
      .transform((value, ctx) => {
        if (!value) return "";
        const normalized = normalizePkMobile(value);
        if (!normalized) {
          ctx.addIssue({
            code: "custom",
            message: t("adminOrders.server.invalidPhone"),
          });
          return z.NEVER;
        }
        return normalized;
      }),
    password: z
      .string()
      .min(10, "Password must be at least 10 characters.")
      .max(128, "Password must be at most 128 characters."),
    confirmPassword: z.string().min(1, "Confirm your password.").max(128),
  })
  .refine((v) => v.password === v.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match.",
  })
  .refine((v) => v.email !== "" || v.phoneNumber !== "", {
    path: ["email"],
    message: t("auth.error.emailOrPhone"),
  });

export const forgotEmailSchema = z.object({
  email: emailFieldSchema,
});

export const forgotPhoneSchema = z.object({
  phoneNumber: pkMobileSchema,
});

export const resetWithTokenSchema = z
  .object({
    newPassword: z
      .string()
      .min(10, "Password must be at least 10 characters.")
      .max(128, "Password must be at most 128 characters."),
    confirmPassword: z.string().min(1, "Confirm your password.").max(128),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match.",
  });

export const resetWithOtpSchema = z
  .object({
    phoneNumber: pkMobileSchema,
    otp: z.string().trim().regex(/^\d{6}$/, t("auth.error.invalidOtp")),
    newPassword: z
      .string()
      .min(10, "Password must be at least 10 characters.")
      .max(128, "Password must be at most 128 characters."),
    confirmPassword: z.string().min(1, "Confirm your password.").max(128),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match.",
  });

export function mapAuthApiError(
  status: number,
  code?: string,
  serverMessage?: string,
  rawFields?: Record<string, string | string[]>,
): { message: string; fields?: Record<string, string> } {
  const fields: Record<string, string> = {};
  if (rawFields) {
    for (const [key, val] of Object.entries(rawFields)) {
      fields[key] = Array.isArray(val) ? (val[0] ?? "") : String(val);
    }
  }

  const normalizedCode = (code ?? "").toUpperCase();

  if (status === 429 || normalizedCode === "RATE_LIMITED") {
    return {
      message: serverMessage?.trim() || t("errors.rateLimited", { seconds: 60 }),
      fields: Object.keys(fields).length > 0 ? fields : undefined,
    };
  }

  if (status === 403 || normalizedCode === "BANNED" || normalizedCode === "USER_BANNED") {
    return {
      message: t("auth.error.banned"),
      fields: Object.keys(fields).length > 0 ? fields : undefined,
    };
  }

  if (
    normalizedCode === "EMAIL_TAKEN" ||
    normalizedCode === "USER_ALREADY_EXISTS" ||
    normalizedCode === "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL"
  ) {
    return {
      message: t("auth.error.emailTaken"),
      fields: { ...fields, email: fields.email ?? t("auth.error.emailTaken") },
    };
  }

  if (normalizedCode === "PHONE_TAKEN" || normalizedCode === "PHONE_NUMBER_ALREADY_EXISTS") {
    return {
      message: t("auth.error.phoneTaken"),
      fields: { ...fields, phoneNumber: fields.phoneNumber ?? t("auth.error.phoneTaken") },
    };
  }

  if (
    normalizedCode === "INVALID_OTP" ||
    normalizedCode === "OTP_EXPIRED" ||
    normalizedCode === "TOO_MANY_ATTEMPTS" ||
    normalizedCode === "INVALID_TOKEN"
  ) {
    return {
      message: t("auth.error.invalidOtp"),
      fields: Object.keys(fields).length > 0 ? fields : undefined,
    };
  }

  if (
    status === 401 ||
    normalizedCode === "INVALID_EMAIL_OR_PASSWORD" ||
    normalizedCode === "INVALID_PHONE_NUMBER_OR_PASSWORD" ||
    normalizedCode === "INVALID_PASSWORD"
  ) {
    return {
      message: t("auth.error.invalidCredentials"),
      fields: Object.keys(fields).length > 0 ? fields : undefined,
    };
  }

  return {
    message: serverMessage?.trim() || t("errors.internal"),
    fields: Object.keys(fields).length > 0 ? fields : undefined,
  };
}

interface ParsedAuthErrorBody {
  code?: string;
  message?: string;
  error?: { code?: string; message?: string; fields?: Record<string, string | string[]> };
}

function tryParseAuthErrorBody(text: string): ParsedAuthErrorBody | null {
  if (!text) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as ParsedAuthErrorBody;
  } catch {
    return null;
  }
}

export async function parseAuthResponseError(res: Response): Promise<{
  message: string;
  fields?: Record<string, string>;
}> {
  const text = await res.text().catch(() => "");
  const parsed = tryParseAuthErrorBody(text);
  const errCode = parsed?.error?.code ?? parsed?.code;
  const errMessage = parsed?.error?.message ?? parsed?.message;
  const errFields = parsed?.error?.fields;
  return mapAuthApiError(res.status, errCode, errMessage, errFields);
}

/**
 * Merges guest localStorage wishlist into the authenticated customer's DB wishlist
 * deterministically before navigating to a route that may not mount `useWishlist()`.
 */
export async function syncGuestWishlistAfterAuth(queryClient: QueryClient): Promise<void> {
  // Sign-up and OTP use plain fetch, so tell Better Auth to re-read the session; <CartSync /> then
  // merges the guest cart into the account (FR-5.1).
  authClient.$store.notify("$sessionSignal");
  const localItems = getGuestWishlistItems();
  if (localItems.length > 0) {
    try {
      const res = await fetch("/api/me/wishlist/merge", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: localItems }),
      });
      if (res.ok) {
        clearGuestWishlist();
      }
    } catch {
      // Non-fatal: `useWishlist()` will retry on next mounted storefront page.
    }
  }
  await queryClient.invalidateQueries({ queryKey: ["me"] });
}

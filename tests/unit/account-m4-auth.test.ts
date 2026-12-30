import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  addGuestWishlistItem,
  clearGuestWishlist,
  getGuestWishlistItems,
} from "@/client/wishlist-store";
import {
  forgotEmailSchema,
  forgotPhoneSchema,
  getAuthNextUrl,
  mapAuthApiError,
  parseAuthResponseError,
  resetWithOtpSchema,
  resetWithTokenSchema,
  resolvePostSignInRedirect,
  resolveSafeRedirect,
  signInEmailSchema,
  signInPhoneSchema,
  signUpSchema,
  syncGuestWishlistAfterAuth,
  toPkLocalDisplay,
} from "@/components/store/account/auth-helpers";
import { isAdminPath } from "@/shared/safe-redirect";
import { t } from "@/i18n";

afterEach(() => {
  vi.unstubAllGlobals();
  clearGuestWishlist();
});

describe("M4 Auth Helpers — safe redirects & formatting", () => {
  it("allows internal single-slash paths and rejects external/loop redirects", () => {
    expect(resolveSafeRedirect("/account")).toBe("/account");
    expect(resolveSafeRedirect("/checkout")).toBe("/checkout");
    expect(resolveSafeRedirect("/account/orders?page=2")).toBe("/account/orders?page=2");
    expect(resolveSafeRedirect(null, "/account/wishlist")).toBe("/account/wishlist");

    expect(resolveSafeRedirect("https://evil.com")).toBe("/account");
    expect(resolveSafeRedirect("//evil.com")).toBe("/account");
    expect(resolveSafeRedirect("/\\evil.com")).toBe("/account");
    expect(resolveSafeRedirect("javascript:alert(1)")).toBe("/account");
    expect(resolveSafeRedirect("/account/login")).toBe("/account");
    expect(resolveSafeRedirect("/account/register?next=/checkout")).toBe("/account");
    expect(resolveSafeRedirect("/account/forgot-password")).toBe("/account");
    expect(resolveSafeRedirect("/account/verify-phone")).toBe("/account");
    expect(resolveSafeRedirect("/admin/login")).toBe("/account");
    expect(resolveSafeRedirect("/account\n/evil")).toBe("/account");
    expect(resolveSafeRedirect("   ")).toBe("/account");
  });

  it("routes post-sign-in redirects by role and blocks open redirects", () => {
    expect(isAdminPath("/admin")).toBe(true);
    expect(isAdminPath("/admin/orders/42")).toBe(true);
    expect(isAdminPath("/admin/login")).toBe(true);
    expect(isAdminPath("/account")).toBe(false);
    expect(isAdminPath("/checkout")).toBe(false);
    expect(isAdminPath("/admin/../account")).toBe(false);

    expect(resolvePostSignInRedirect("admin", "/admin/orders?status=pending")).toBe(
      "/admin/orders?status=pending",
    );
    expect(resolvePostSignInRedirect("staff", "/admin/users")).toBe("/admin/users");
    expect(resolvePostSignInRedirect("admin", "/admin/login")).toBe("/admin");
    expect(resolvePostSignInRedirect("admin", "/checkout")).toBe("/admin");
    expect(resolvePostSignInRedirect("admin", undefined)).toBe("/admin");

    expect(resolvePostSignInRedirect("customer", "/checkout")).toBe("/checkout");
    expect(resolvePostSignInRedirect("customer", "/account/orders")).toBe("/account/orders");
    expect(resolvePostSignInRedirect("customer", "/admin")).toBe("/account");
    expect(resolvePostSignInRedirect("customer", "/admin/users")).toBe("/account");
    expect(resolvePostSignInRedirect("customer", "https://evil.example")).toBe("/account");
    expect(resolvePostSignInRedirect(null, "/admin")).toBe("/account");
    expect(resolvePostSignInRedirect(null, "/checkout")).toBe("/checkout");
  });

  it("extracts next or redirect from searchParams cleanly", () => {
    expect(getAuthNextUrl({ next: "/checkout" })).toBe("/checkout");
    expect(getAuthNextUrl({ redirect: ["/account/addresses", "/ignored"] })).toBe(
      "/account/addresses",
    );
    expect(getAuthNextUrl({ next: "//attacker.test" })).toBe("/account");
  });

  it("strips +92 prefix for PkPhoneInput display", () => {
    expect(toPkLocalDisplay("+923001234567")).toBe("3001234567");
    expect(toPkLocalDisplay("0300 1234567")).toBe("0300 1234567");
    expect(toPkLocalDisplay(null)).toBe("");
  });
});

describe("M4 Auth Schemas & Error Mapping", () => {
  it("normalizes +92 mobile numbers across sign-in, sign-up, and reset schemas", () => {
    const signInRes = signInPhoneSchema.safeParse({
      phoneNumber: "0300 1234567",
      password: "secure-password-10",
    });
    expect(signInRes.success).toBe(true);
    if (signInRes.success) {
      expect(signInRes.data.phoneNumber).toBe("+923001234567");
    }

    const emailRes = signInEmailSchema.safeParse({
      email: "  Bilal@ZainWear.PK ",
      password: "password123",
    });
    expect(emailRes.success).toBe(true);
    if (emailRes.success) {
      expect(emailRes.data.email).toBe("bilal@zainwear.pk");
    }

    const signUpOk = signUpSchema.safeParse({
      name: "Bilal Raza",
      email: "bilal@zainwear.pk",
      phoneNumber: "0321-9876543",
      password: "strong-password-12",
      confirmPassword: "strong-password-12",
    });
    expect(signUpOk.success).toBe(true);
    if (signUpOk.success) {
      expect(signUpOk.data.phoneNumber).toBe("+923219876543");
    }

    const signUpOptionalPhone = signUpSchema.safeParse({
      name: "Bilal Raza",
      email: "bilal@zainwear.pk",
      phoneNumber: "",
      password: "strong-password-12",
      confirmPassword: "strong-password-12",
    });
    expect(signUpOptionalPhone.success).toBe(true);

    const signUpMismatch = signUpSchema.safeParse({
      name: "Bilal Raza",
      email: "bilal@zainwear.pk",
      password: "short",
      confirmPassword: "other",
    });
    expect(signUpMismatch.success).toBe(false);

    expect(forgotEmailSchema.safeParse({ email: "BILAL@EXAMPLE.PK" }).success).toBe(true);
    expect(forgotPhoneSchema.safeParse({ phoneNumber: "0300 4512890" }).success).toBe(true);
    expect(
      resetWithTokenSchema.safeParse({
        newPassword: "new-password-123",
        confirmPassword: "new-password-123",
      }).success,
    ).toBe(true);

    const otpResetOk = resetWithOtpSchema.safeParse({
      phoneNumber: "03331234567",
      otp: "482910",
      newPassword: "new-password-10",
      confirmPassword: "new-password-10",
    });
    expect(otpResetOk.success).toBe(true);
    if (otpResetOk.success) {
      expect(otpResetOk.data.phoneNumber).toBe("+923331234567");
    }
  });

  it("maps HTTP statuses, Better Auth codes, and Response JSON errors to i18n strings", async () => {
    expect(
      mapAuthApiError(
        429,
        "RATE_LIMITED",
        "Too many attempts. Please wait 45 seconds and try again.",
      ),
    ).toEqual({
      message: "Too many attempts. Please wait 45 seconds and try again.",
      fields: undefined,
    });
    expect(mapAuthApiError(403, "BANNED")).toEqual({
      message: t("auth.error.banned"),
      fields: undefined,
    });
    expect(mapAuthApiError(409, "EMAIL_TAKEN")).toEqual({
      message: t("auth.error.emailTaken"),
      fields: { email: t("auth.error.emailTaken") },
    });
    expect(mapAuthApiError(409, "PHONE_TAKEN")).toEqual({
      message: t("auth.error.phoneTaken"),
      fields: { phoneNumber: t("auth.error.phoneTaken") },
    });
    expect(mapAuthApiError(400, "INVALID_OTP")).toEqual({
      message: t("auth.error.invalidOtp"),
      fields: undefined,
    });
    expect(mapAuthApiError(401, "INVALID_EMAIL_OR_PASSWORD")).toEqual({
      message: t("auth.error.invalidCredentials"),
      fields: undefined,
    });

    const res = new Response(
      JSON.stringify({
        error: {
          code: "PHONE_TAKEN",
          message: "Taken",
          fields: { phoneNumber: ["Phone already exists."] },
        },
      }),
      { status: 409 },
    );
    expect(await parseAuthResponseError(res)).toEqual({
      message: t("auth.error.phoneTaken"),
      fields: { phoneNumber: "Phone already exists." },
    });
  });
});

describe("M4 Auth Post-Sign-In Wishlist Merge", () => {
  it("posts guest wishlist items to /api/me/wishlist/merge and clears local storage", async () => {
    addGuestWishlistItem(11, 101);
    expect(getGuestWishlistItems()).toHaveLength(1);

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ items: [] }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const qc = new QueryClient();
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");
    await syncGuestWishlistAfterAuth(qc);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/me/wishlist/merge");
    expect(getGuestWishlistItems()).toHaveLength(0);
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["me"] });
  });

  it("skips merge request when guest wishlist is empty", async () => {
    clearGuestWishlist();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const qc = new QueryClient();
    await syncGuestWishlistAfterAuth(qc);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

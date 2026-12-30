"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import ArrowRight from "lucide-react/icons/arrow-right";
import CircleAlert from "lucide-react/icons/circle-alert";
import Smartphone from "lucide-react/icons/smartphone";
import { authClient } from "@/client/auth-client";
import { GoogleIcon } from "@/components/store/google-icon";
import { routes } from "@/components/store/links";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useHydrated } from "@/components/use-hydrated";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import {
  mapAuthApiError,
  parseAuthResponseError,
  resolvePostSignInRedirect,
  signInEmailSchema,
  signInPhoneSchema,
  signUpSchema,
  syncGuestWishlistAfterAuth,
} from "./auth-helpers";
import { PasswordInput } from "./password-input";
import { PkPhoneInput } from "./pk-phone-input";

// FR-A: Google sign-in only works once the OAuth keys are set; until then it is shown as "Soon".
function GoogleSignIn({ googleEnabled, disabled, nextUrl }: { googleEnabled: boolean; disabled: boolean; nextUrl: string }) {
  return (
    <>
      <div className="flex items-center gap-3 py-1">
        <div className="grow border-t border-border" />
        <span className="text-xs text-muted-foreground uppercase">{t("auth.or")}</span>
        <div className="grow border-t border-border" />
      </div>
      <Button
        type="button"
        variant="ghost"
        size="lg"
        className="h-11 w-full rounded-lg bg-surface lg:h-11"
        disabled={disabled || !googleEnabled}
        onClick={
          googleEnabled
            ? () => void authClient.signIn.social({ provider: "google", callbackURL: nextUrl })
            : undefined
        }
      >
        <GoogleIcon className="size-4" />
        {t("auth.signIn.google")}
        {googleEnabled ? null : <Badge variant="secondary">{t("common.soon")}</Badge>}
      </Button>
    </>
  );
}

export interface CustomerAuthViewProps {
  initialTab: "signin" | "signup";
  rawNext?: string;
  googleEnabled: boolean;
  storeName: string;
  whatsappOtpEnabled?: boolean;
}

export function CustomerAuthView({
  initialTab,
  rawNext,
  googleEnabled,
  storeName,
  whatsappOtpEnabled = false,
}: CustomerAuthViewProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const hydrated = useHydrated();

  const customerNextUrl = resolvePostSignInRedirect("customer", rawNext);
  const googleCallbackUrl = rawNext ? `/account?next=${encodeURIComponent(rawNext)}` : "/account";

  const [tab, setTab] = React.useState<"signin" | "signup">(initialTab);
  const [signInMode, setSignInMode] = React.useState<"email" | "phone">("email");

  // Sign-in form state
  const [signInEmail, setSignInEmail] = React.useState("");
  const [signInPhone, setSignInPhone] = React.useState("");
  const [signInPassword, setSignInPassword] = React.useState("");
  const [signInError, setSignInError] = React.useState<string | null>(null);
  const [signInFields, setSignInFields] = React.useState<Record<string, string>>({});
  const [signInPending, setSignInPending] = React.useState(false);
  const signInPendingRef = React.useRef(false);

  // Sign-up form state
  const [signUpName, setSignUpName] = React.useState("");
  const [signUpEmail, setSignUpEmail] = React.useState("");
  const [signUpPhone, setSignUpPhone] = React.useState("");
  const [signUpPassword, setSignUpPassword] = React.useState("");
  const [signUpConfirm, setSignUpConfirm] = React.useState("");
  const [signUpError, setSignUpError] = React.useState<string | null>(null);
  const [signUpFields, setSignUpFields] = React.useState<Record<string, string>>({});
  const [signUpPending, setSignUpPending] = React.useState(false);
  const signUpPendingRef = React.useRef(false);

  const handleTabChange = (nextTab: string) => {
    const resolved = nextTab === "signup" ? "signup" : "signin";
    setTab(resolved);
    setSignInError(null);
    setSignUpError(null);
    if (typeof window !== "undefined") {
      const params = new URLSearchParams();
      if (resolved === "signup") params.set("tab", "signup");
      if (rawNext) params.set("next", rawNext);
      const qs = params.toString();
      window.history.replaceState(null, "", qs ? `/account?${qs}` : "/account");
    }
  };

  const navigateAfterSignIn = async () => {
    const sessionRes = await authClient.getSession({ fetchOptions: { cache: "no-store" } });
    const role = (sessionRes.data?.user as { role?: string | null } | undefined)?.role ?? null;
    const isStaff = role === "admin" || role === "staff";
    if (!isStaff) {
      await syncGuestWishlistAfterAuth(queryClient);
    } else {
      authClient.$store.notify("$sessionSignal");
      await queryClient.invalidateQueries({ queryKey: ["me"] });
    }
    const target = resolvePostSignInRedirect(role, rawNext);
    if (
      target === "/account" &&
      typeof window !== "undefined" &&
      window.location.pathname === "/account" &&
      !window.location.search
    ) {
      router.refresh();
    } else {
      router.replace(target);
      router.refresh();
    }
  };

  const handleSignInSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (signInPendingRef.current) return;
    // Set just before navigating away: the button keeps its spinner until the
    // next page replaces this one, instead of flashing back to "Sign in".
    let navigating = false;
    setSignInError(null);
    setSignInFields({});

    if (signInMode === "email") {
      const parsed = signInEmailSchema.safeParse({
        email: signInEmail,
        password: signInPassword,
      });
      if (!parsed.success) {
        const nextFields: Record<string, string> = {};
        for (const issue of parsed.error.issues) {
          const key = String(issue.path[0] ?? "_");
          nextFields[key] ??= issue.message;
        }
        setSignInFields(nextFields);
        return;
      }

      signInPendingRef.current = true;
      setSignInPending(true);
      try {
        const res = await authClient.signIn.email({
          email: parsed.data.email,
          password: parsed.data.password,
        });
        if (res.error) {
          const errObj = res.error as { status?: number; code?: string; message?: string };
          const mapped = mapAuthApiError(errObj.status ?? 401, errObj.code, errObj.message);
          setSignInError(mapped.message);
          if (mapped.fields) setSignInFields(mapped.fields);
          return;
        }

        await navigateAfterSignIn();
        navigating = true;
      } catch {
        setSignInError(t("orders.ui.error.network"));
      } finally {
        if (!navigating) {
          signInPendingRef.current = false;
          setSignInPending(false);
        }
      }
      return;
    }

    const parsedPhone = signInPhoneSchema.safeParse({
      phoneNumber: signInPhone,
      password: signInPassword,
    });
    if (!parsedPhone.success) {
      const nextFields: Record<string, string> = {};
      for (const issue of parsedPhone.error.issues) {
        const key = String(issue.path[0] ?? "_");
        nextFields[key] ??= issue.message;
      }
      setSignInFields(nextFields);
      return;
    }

    signInPendingRef.current = true;
    setSignInPending(true);
    try {
      const res = await authClient.signIn.phoneNumber({
        phoneNumber: parsedPhone.data.phoneNumber,
        password: parsedPhone.data.password,
      });
      if (res.error) {
        const errObj = res.error as { status?: number; code?: string; message?: string };
        const mapped = mapAuthApiError(errObj.status ?? 401, errObj.code, errObj.message);
        setSignInError(mapped.message);
        if (mapped.fields) setSignInFields(mapped.fields);
        return;
      }

      await navigateAfterSignIn();
      navigating = true;
    } catch {
      setSignInError(t("orders.ui.error.network"));
    } finally {
      if (!navigating) {
        signInPendingRef.current = false;
        setSignInPending(false);
      }
    }
  };

  const handleSignUpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (signUpPendingRef.current) return;
    let navigating = false;
    setSignUpError(null);
    setSignUpFields({});

    const parsed = signUpSchema.safeParse({
      name: signUpName,
      email: signUpEmail,
      phoneNumber: signUpPhone,
      password: signUpPassword,
      confirmPassword: signUpConfirm,
    });

    if (!parsed.success) {
      const nextFields: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "_");
        nextFields[key] ??= issue.message;
      }
      setSignUpFields(nextFields);
      return;
    }

    signUpPendingRef.current = true;
    setSignUpPending(true);
    try {
      const payload: Record<string, string> = {
        name: parsed.data.name,
        password: parsed.data.password,
      };
      if (parsed.data.email) payload.email = parsed.data.email;
      if (parsed.data.phoneNumber && whatsappOtpEnabled) {
        payload.phoneNumber = parsed.data.phoneNumber;
      }

      const res = await fetch("/api/auth/sign-up/email", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const mapped = await parseAuthResponseError(res);
        setSignUpError(mapped.message);
        if (mapped.fields) setSignUpFields(mapped.fields);
        return;
      }

      await authClient.getSession({ fetchOptions: { cache: "no-store" } });
      await syncGuestWishlistAfterAuth(queryClient);

      if (parsed.data.phoneNumber && whatsappOtpEnabled) {
        let otpSent = false;
        try {
          const otpRes = await fetch("/api/auth/phone-otp/send", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              phoneNumber: parsed.data.phoneNumber,
              purpose: "verify",
            }),
          });
          otpSent = otpRes.ok;
        } catch {
          otpSent = false;
        }
        const verifyParams = new URLSearchParams({
          phone: parsed.data.phoneNumber,
          next: customerNextUrl,
          sent: otpSent ? "1" : "0",
        });
        navigating = true;
        router.replace(`/account/verify-phone?${verifyParams.toString()}`);
        router.refresh();
        return;
      }

      navigating = true;
      if (
        customerNextUrl === "/account" &&
        typeof window !== "undefined" &&
        window.location.pathname === "/account" &&
        !window.location.search
      ) {
        router.refresh();
      } else {
        router.replace(customerNextUrl);
        router.refresh();
      }
    } catch {
      setSignUpError(t("orders.ui.error.network"));
      } finally {
        if (!navigating) {
          signUpPendingRef.current = false;
          setSignUpPending(false);
        }
      }
  };

  const title = tab === "signup" ? t("auth.signUp.title") : t("auth.signIn.title", { name: storeName });
  const subtitle = tab === "signup" ? t("auth.signUp.subtitle") : t("auth.signIn.subtitle");

  return (
    <div>
      <div className="mb-6 flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="text-sm text-muted-foreground">{subtitle}</p>
      </div>
      <Tabs value={tab} onValueChange={handleTabChange} className="gap-5">
        <TabsList className="grid h-auto! w-full grid-cols-2 rounded-xl bg-surface p-1">
          <TabsTrigger value="signin" className="h-auto min-h-11 rounded-lg text-sm text-muted-foreground data-active:bg-card data-active:shadow-card lg:min-h-9">
            {t("auth.tab.signIn")}
          </TabsTrigger>
          <TabsTrigger value="signup" className="h-auto min-h-11 rounded-lg text-sm text-muted-foreground data-active:bg-card data-active:shadow-card lg:min-h-9">
            {t("auth.tab.signUp")}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="signin" className="mt-0">
          <form method="post" onSubmit={handleSignInSubmit} noValidate className="flex flex-col gap-5">
            <div className="flex justify-center">
              <div
                role="group"
                aria-label={t("auth.tab.signIn")}
                className="inline-flex rounded-full bg-surface p-1"
              >
                <button
                  type="button"
                  aria-pressed={signInMode === "email"}
                  onClick={() => {
                    setSignInMode("email");
                    setSignInError(null);
                    setSignInFields({});
                  }}
                  className={cn(
                    "min-h-11 rounded-full px-4 text-xs font-medium transition-colors lg:min-h-9",
                    signInMode === "email"
                      ? "bg-primary text-primary-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t("auth.mode.email")}
                </button>
                <button
                  type="button"
                  aria-pressed={signInMode === "phone"}
                  onClick={() => {
                    setSignInMode("phone");
                    setSignInError(null);
                    setSignInFields({});
                  }}
                  className={cn(
                    "min-h-11 rounded-full px-4 text-xs font-medium transition-colors lg:min-h-9",
                    signInMode === "phone"
                      ? "bg-primary text-primary-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t("auth.mode.phone")}
                </button>
              </div>
            </div>

            {signInError ? (
              <Alert variant="destructive" role="alert">
                <CircleAlert aria-hidden />
                <AlertDescription>{signInError}</AlertDescription>
              </Alert>
            ) : null}

            <FieldGroup>
              {signInMode === "email" ? (
                <Field data-invalid={Boolean(signInFields.email) || undefined}>
                  <FieldLabel htmlFor="signin-email">{t("auth.field.email")}</FieldLabel>
                  <Input
                    id="signin-email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    value={signInEmail}
                    onChange={(e) => setSignInEmail(e.target.value)}
                    disabled={!hydrated || signInPending}
                    aria-invalid={Boolean(signInFields.email) || undefined}
                    placeholder="bilal@example.pk"
                  />
                  {signInFields.email ? <FieldError>{signInFields.email}</FieldError> : null}
                </Field>
              ) : (
                <Field data-invalid={Boolean(signInFields.phoneNumber) || undefined}>
                  <FieldLabel htmlFor="signin-phone">{t("auth.field.phone")}</FieldLabel>
                  <PkPhoneInput
                    id="signin-phone"
                    name="phoneNumber"
                    value={signInPhone}
                    onChange={setSignInPhone}
                    disabled={!hydrated || signInPending}
                    invalid={Boolean(signInFields.phoneNumber)}
                    describedBy={signInFields.phoneNumber ? "signin-phone-err" : "signin-phone-hint"}
                  />
                  <FieldDescription id="signin-phone-hint">
                    {t("auth.field.phoneHint")}
                  </FieldDescription>
                  {signInFields.phoneNumber ? (
                    <FieldError id="signin-phone-err">{signInFields.phoneNumber}</FieldError>
                  ) : null}
                </Field>
              )}

              <Field data-invalid={Boolean(signInFields.password) || undefined}>
                <div className="flex items-center justify-between gap-2">
                  <FieldLabel htmlFor="signin-password">{t("auth.field.password")}</FieldLabel>
                  <Link
                    href="/account/forgot-password"
                    className="inline-flex min-h-11 items-center text-xs font-medium text-brand hover:underline lg:min-h-0"
                  >
                    {t("auth.forgot.link")}
                  </Link>
                </div>
                <PasswordInput
                  id="signin-password"
                  name="password"
                  autoComplete="current-password"
                  value={signInPassword}
                  onChange={(e) => setSignInPassword(e.target.value)}
                  disabled={!hydrated || signInPending}
                  invalid={Boolean(signInFields.password)}
                />
                {signInFields.password ? <FieldError>{signInFields.password}</FieldError> : null}
              </Field>
            </FieldGroup>

            {signInMode === "phone" && whatsappOtpEnabled ? (
              <div className="flex items-center justify-between rounded-xl bg-surface px-3 py-2 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <Smartphone aria-hidden className="size-3.5 text-brand" />
                  <span>{t("auth.otp.title")}</span>
                </span>
                <Link
                  href={`/account/verify-phone?next=${encodeURIComponent(customerNextUrl)}`}
                  className="inline-flex min-h-11 items-center font-medium text-brand hover:underline lg:min-h-0"
                >
                  {t("account.verifyNow")}
                </Link>
              </div>
            ) : null}

            <Button type="submit" size="lg" className="h-11 w-full rounded-xl lg:h-11" disabled={!hydrated || signInPending}>
              {signInPending ? <Spinner /> : null}
              {signInPending ? t("auth.signIn.submitting") : t("auth.signIn.submit")}
            </Button>

            <GoogleSignIn googleEnabled={googleEnabled} disabled={!hydrated || signInPending} nextUrl={googleCallbackUrl} />
          </form>
        </TabsContent>

        <TabsContent value="signup" className="mt-0">
          <form method="post" onSubmit={handleSignUpSubmit} noValidate className="flex flex-col gap-5">
            {signUpError ? (
              <Alert variant="destructive" role="alert">
                <CircleAlert aria-hidden />
                <AlertDescription>{signUpError}</AlertDescription>
              </Alert>
            ) : null}

            <FieldGroup>
              <Field data-invalid={Boolean(signUpFields.name) || undefined}>
                <FieldLabel htmlFor="signup-name">{t("auth.field.name")}</FieldLabel>
                <Input
                  id="signup-name"
                  name="name"
                  type="text"
                  autoComplete="name"
                  value={signUpName}
                  onChange={(e) => setSignUpName(e.target.value)}
                  disabled={!hydrated || signUpPending}
                  aria-invalid={Boolean(signUpFields.name) || undefined}
                  placeholder="Bilal Raza"
                />
                {signUpFields.name ? <FieldError>{signUpFields.name}</FieldError> : null}
              </Field>

              <Field data-invalid={Boolean(signUpFields.email) || undefined}>
                <FieldLabel htmlFor="signup-email">{t("auth.field.email")}</FieldLabel>
                <Input
                  id="signup-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  value={signUpEmail}
                  onChange={(e) => setSignUpEmail(e.target.value)}
                  disabled={!hydrated || signUpPending}
                  aria-invalid={Boolean(signUpFields.email) || undefined}
                  placeholder="bilal@example.pk"
                />
                <FieldDescription>{t("auth.field.emailOrPhoneHint")}</FieldDescription>
                {signUpFields.email ? <FieldError>{signUpFields.email}</FieldError> : null}
              </Field>

              <Field data-invalid={Boolean(signUpFields.phoneNumber) || undefined}>
                <FieldLabel htmlFor="signup-phone">{t("auth.field.phone")}</FieldLabel>
                <PkPhoneInput
                  id="signup-phone"
                  name="phoneNumber"
                  value={signUpPhone}
                  onChange={setSignUpPhone}
                  disabled={!hydrated || signUpPending}
                  invalid={Boolean(signUpFields.phoneNumber)}
                  describedBy={signUpFields.phoneNumber ? "signup-phone-err" : "signup-phone-hint"}
                />
                <FieldDescription id="signup-phone-hint">
                  {t("auth.field.phoneHint")}
                </FieldDescription>
                {signUpFields.phoneNumber ? (
                  <FieldError id="signup-phone-err">{signUpFields.phoneNumber}</FieldError>
                ) : null}
              </Field>

              <Field data-invalid={Boolean(signUpFields.password) || undefined}>
                <FieldLabel htmlFor="signup-password">{t("auth.field.password")}</FieldLabel>
                <PasswordInput
                  id="signup-password"
                  name="password"
                  autoComplete="new-password"
                  value={signUpPassword}
                  onChange={(e) => setSignUpPassword(e.target.value)}
                  disabled={!hydrated || signUpPending}
                  invalid={Boolean(signUpFields.password)}
                />
                {signUpFields.password ? <FieldError>{signUpFields.password}</FieldError> : null}
              </Field>

              <Field data-invalid={Boolean(signUpFields.confirmPassword) || undefined}>
                <FieldLabel htmlFor="signup-confirm-password">
                  {t("auth.field.confirmPassword")}
                </FieldLabel>
                <PasswordInput
                  id="signup-confirm-password"
                  name="confirmPassword"
                  autoComplete="new-password"
                  value={signUpConfirm}
                  onChange={(e) => setSignUpConfirm(e.target.value)}
                  disabled={!hydrated || signUpPending}
                  invalid={Boolean(signUpFields.confirmPassword)}
                />
                {signUpFields.confirmPassword ? (
                  <FieldError>{signUpFields.confirmPassword}</FieldError>
                ) : null}
              </Field>
            </FieldGroup>

            <Button type="submit" size="lg" className="h-11 w-full rounded-xl lg:h-11" disabled={!hydrated || signUpPending}>
              {signUpPending ? <Spinner /> : null}
              {signUpPending ? t("auth.signUp.submitting") : t("auth.signUp.submit")}
            </Button>

            <GoogleSignIn googleEnabled={googleEnabled} disabled={!hydrated || signUpPending} nextUrl={googleCallbackUrl} />
          </form>
        </TabsContent>
      </Tabs>

      <p className="mt-6 flex flex-wrap items-center justify-center gap-x-1.5 rounded-xl bg-surface px-4 py-2 text-center text-sm text-muted-foreground lg:py-4">
        <span>{t("auth.signIn.guestHelper")}</span>
        <Link
          href={routes.trackOrder}
          className="inline-flex min-h-11 items-center gap-1 font-semibold text-brand hover:underline lg:min-h-0"
        >
          {t("auth.signIn.trackOrder")}
          <ArrowRight aria-hidden className="size-3.5" />
        </Link>
      </p>
    </div>
  );
}

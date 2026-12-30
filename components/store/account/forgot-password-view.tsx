"use client";

import * as React from "react";
import Link from "next/link";
import ArrowLeft from "lucide-react/icons/arrow-left";
import CircleAlert from "lucide-react/icons/circle-alert";
import CircleCheck from "lucide-react/icons/circle-check";
import Clock from "lucide-react/icons/clock";
import KeyRound from "lucide-react/icons/key-round";
import MailCheck from "lucide-react/icons/mail-check";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { useHydrated } from "@/components/use-hydrated";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { normalizePkMobile } from "@/shared/phone";
import {
  forgotEmailSchema,
  forgotPhoneSchema,
  parseAuthResponseError,
  resetWithOtpSchema,
  resetWithTokenSchema,
} from "./auth-helpers";
import { AuthShell } from "./auth-shell";
import { PasswordInput } from "./password-input";
import { PkPhoneInput } from "./pk-phone-input";
import { WhatsappOtpCallout } from "./whatsapp-otp-callout";

export interface ForgotPasswordViewProps {
  initialToken?: string | null;
  whatsappOtpEnabled?: boolean;
}

const RESEND_COOLDOWN_SECONDS = 60;

export function ForgotPasswordView({ initialToken = null, whatsappOtpEnabled = false }: ForgotPasswordViewProps) {
  const hydrated = useHydrated();
  const [mode, setMode] = React.useState<"email" | "phone">("email");
  const [email, setEmail] = React.useState("");
  const [emailSent, setEmailSent] = React.useState(false);

  const [phoneInput, setPhoneInput] = React.useState("");
  const [normalizedPhone, setNormalizedPhone] = React.useState<string | null>(null);
  const [otpCode, setOtpCode] = React.useState("");
  const [cooldown, setCooldown] = React.useState(0);

  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [resetSuccess, setResetSuccess] = React.useState(false);

  const [error, setError] = React.useState<string | null>(null);
  const [fields, setFields] = React.useState<Record<string, string>>({});
  const [pending, setPending] = React.useState(false);
  const [resending, setResending] = React.useState(false);
  const pendingRef = React.useRef(false);

  React.useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const handleTokenReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pendingRef.current) return;
    setError(null);
    setFields({});

    const parsed = resetWithTokenSchema.safeParse({ newPassword, confirmPassword });
    if (!parsed.success) {
      const nextFields: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "_");
        nextFields[key] ??= issue.message;
      }
      setFields(nextFields);
      return;
    }

    pendingRef.current = true;
    setPending(true);
    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          newPassword: parsed.data.newPassword,
          token: initialToken,
        }),
      });
      if (!res.ok) {
        const mapped = await parseAuthResponseError(res);
        setError(mapped.message);
        if (mapped.fields) setFields(mapped.fields);
        return;
      }
      setResetSuccess(true);
      toast.success(t("auth.forgot.success"));
    } catch {
      setError(t("orders.ui.error.network"));
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  };

  const handleEmailRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pendingRef.current) return;
    setError(null);
    setFields({});

    const trimmed = email.trim();
    const isEmail = forgotEmailSchema.safeParse({ email: trimmed }).success;
    const isPhone = !whatsappOtpEnabled && normalizePkMobile(trimmed) !== null;

    if (!isEmail && !isPhone) {
      setFields({
        email: whatsappOtpEnabled
          ? t("errors.validation")
          : t("auth.forgot.identifierInvalid"),
      });
      return;
    }

    pendingRef.current = true;
    setPending(true);
    try {
      const endpoint = whatsappOtpEnabled ? "/api/auth/request-password-reset" : "/api/auth/forgot-password";
      const payload = whatsappOtpEnabled
        ? { email: trimmed.toLowerCase(), redirectTo: "/account/forgot-password" }
        : { identifier: trimmed };
      const res = await fetch(endpoint, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const mapped = await parseAuthResponseError(res);
        setError(mapped.message);
        if (mapped.fields?.identifier) {
          setFields({ email: mapped.fields.identifier });
        }
        return;
      }
      setEmailSent(true);
    } catch {
      setError(t("orders.ui.error.network"));
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  };

  const sendResetOtp = async (phone: string) => {
    const res = await fetch("/api/auth/phone-otp/send", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phoneNumber: phone, purpose: "reset" }),
    });
    if (!res.ok) {
      const mapped = await parseAuthResponseError(res);
      setError(mapped.message);
      return false;
    }
    setCooldown(RESEND_COOLDOWN_SECONDS);
    return true;
  };

  const handlePhoneStep1 = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pendingRef.current) return;
    setError(null);
    setFields({});

    const parsed = forgotPhoneSchema.safeParse({ phoneNumber: phoneInput });
    if (!parsed.success) {
      setFields({ phoneNumber: parsed.error.issues[0]?.message ?? t("errors.validation") });
      return;
    }

    pendingRef.current = true;
    setPending(true);
    try {
      const ok = await sendResetOtp(parsed.data.phoneNumber);
      if (ok) {
        setNormalizedPhone(parsed.data.phoneNumber);
      }
    } catch {
      setError(t("orders.ui.error.network"));
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  };

  const handlePhoneStep2 = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!normalizedPhone || pendingRef.current) return;
    setError(null);
    setFields({});

    const parsed = resetWithOtpSchema.safeParse({
      phoneNumber: normalizedPhone,
      otp: otpCode,
      newPassword,
      confirmPassword,
    });
    if (!parsed.success) {
      const nextFields: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "_");
        nextFields[key] ??= issue.message;
      }
      setFields(nextFields);
      return;
    }

    pendingRef.current = true;
    setPending(true);
    try {
      const res = await fetch("/api/auth/phone-number/reset-password", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phoneNumber: parsed.data.phoneNumber,
          otp: parsed.data.otp,
          newPassword: parsed.data.newPassword,
        }),
      });
      if (!res.ok) {
        const mapped = await parseAuthResponseError(res);
        setError(mapped.message);
        if (mapped.fields) setFields(mapped.fields);
        return;
      }
      setResetSuccess(true);
      toast.success(t("auth.forgot.success"));
    } catch {
      setError(t("orders.ui.error.network"));
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  };

  const handleResendOtp = async () => {
    if (!normalizedPhone || cooldown > 0) return;
    setError(null);
    setResending(true);
    try {
      await sendResetOtp(normalizedPhone);
    } catch {
      setError(t("orders.ui.error.network"));
    } finally {
      setResending(false);
    }
  };

  const title = initialToken ? t("auth.forgot.resetTitle") : t("auth.forgot.title");
  const subtitle = initialToken
    ? t("auth.signIn.subtitle")
    : whatsappOtpEnabled
      ? t("auth.forgot.subtitle")
      : t("auth.forgot.subtitleEmail");

  return (
    <AuthShell title={title} subtitle={subtitle}>
      {resetSuccess ? (
        <div className="flex flex-col items-center gap-5 text-center">
          <div className="flex size-12 items-center justify-center rounded-2xl bg-success-soft text-success-soft-foreground">
            <CircleCheck aria-hidden className="size-6" />
          </div>
          <p className="text-sm text-foreground">{t("auth.forgot.success")}</p>
          <Button asChild size="lg" className="h-11 w-full rounded-xl lg:h-11">
            <Link href="/account/login">{t("auth.tab.signIn")}</Link>
          </Button>
        </div>
      ) : initialToken ? (
        <form method="post" onSubmit={handleTokenReset} noValidate className="flex flex-col gap-5">
          <div className="flex justify-center">
            <div className="flex size-11 items-center justify-center rounded-2xl bg-brand-soft text-brand">
              <KeyRound aria-hidden className="size-5" />
            </div>
          </div>

          {error ? (
            <Alert variant="destructive">
              <CircleAlert aria-hidden />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}

          <FieldGroup>
            <Field data-invalid={Boolean(fields.newPassword) || undefined}>
              <FieldLabel htmlFor="reset-token-new-password">
                {t("auth.forgot.newPassword")}
              </FieldLabel>
              <PasswordInput
                id="reset-token-new-password"
                name="newPassword"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                disabled={!hydrated || pending}
                invalid={Boolean(fields.newPassword)}
              />
              {fields.newPassword ? <FieldError>{fields.newPassword}</FieldError> : null}
            </Field>

            <Field data-invalid={Boolean(fields.confirmPassword) || undefined}>
              <FieldLabel htmlFor="reset-token-confirm-password">
                {t("auth.field.confirmPassword")}
              </FieldLabel>
              <PasswordInput
                id="reset-token-confirm-password"
                name="confirmPassword"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                disabled={!hydrated || pending}
                invalid={Boolean(fields.confirmPassword)}
              />
              {fields.confirmPassword ? <FieldError>{fields.confirmPassword}</FieldError> : null}
            </Field>
          </FieldGroup>

          <Button type="submit" size="lg" className="w-full" disabled={!hydrated || pending}>
            {pending ? <Spinner /> : null}
            {t("auth.forgot.submit")}
          </Button>
        </form>
      ) : (
        <div className="flex flex-col gap-5">
          {whatsappOtpEnabled ? (
            <div className="flex justify-center">
              <div role="group" aria-label={t("auth.forgot.title")} className="inline-flex rounded-full bg-muted p-1">
                <button
                  type="button"
                  aria-pressed={mode === "email"}
                  onClick={() => {
                    setMode("email");
                    setError(null);
                    setFields({});
                  }}
                  className={cn(
                    "min-h-11 rounded-full px-4 text-xs font-medium transition-colors lg:min-h-9",
                    mode === "email"
                      ? "bg-primary text-primary-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t("auth.mode.email")}
                </button>
                <button
                  type="button"
                  aria-pressed={mode === "phone"}
                  onClick={() => {
                    setMode("phone");
                    setError(null);
                    setFields({});
                  }}
                  className={cn(
                    "min-h-11 rounded-full px-4 text-xs font-medium transition-colors lg:min-h-9",
                    mode === "phone"
                      ? "bg-primary text-primary-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t("auth.mode.phone")}
                </button>
              </div>
            </div>
          ) : null}

          {error ? (
            <Alert variant="destructive">
              <CircleAlert aria-hidden />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}

          {mode === "email" ? (
            emailSent ? (
              <div className="flex flex-col items-center gap-5 text-center">
                <div className="flex size-12 items-center justify-center rounded-2xl bg-brand-soft text-brand">
                  <MailCheck aria-hidden className="size-6" />
                </div>
                <div className="flex flex-col gap-2">
                  <h2 className="font-heading text-lg font-semibold text-foreground">
                    {t("auth.forgot.sentTitle")}
                  </h2>
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    {t("auth.forgot.emailSent")}
                  </p>
                </div>
                <div className="flex w-full items-start gap-2.5 rounded-xl bg-surface px-3.5 py-3 text-left text-xs text-muted-foreground">
                  <Clock aria-hidden className="mt-0.5 size-4 shrink-0 text-brand" />
                  <span>{t("auth.forgot.sentTip")}</span>
                </div>
                <div className="flex w-full flex-col gap-2">
                  <Button asChild size="lg" className="h-11 w-full rounded-xl lg:h-11">
                    <Link href="/account/login">{t("auth.forgot.backToSignIn")}</Link>
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="min-h-11 w-full text-muted-foreground hover:text-foreground lg:min-h-9"
                    onClick={() => {
                      setEmailSent(false);
                      setError(null);
                      setFields({});
                    }}
                  >
                    {t("auth.forgot.tryAnother")}
                  </Button>
                </div>
              </div>
            ) : (
              <form method="post" onSubmit={handleEmailRequest} noValidate className="flex flex-col gap-5">
                <Field data-invalid={Boolean(fields.email) || undefined}>
                  <FieldLabel htmlFor="forgot-email">
                    {whatsappOtpEnabled ? t("auth.field.email") : t("auth.forgot.identifierLabel")}
                  </FieldLabel>
                  <Input
                    id="forgot-email"
                    name="email"
                    type={whatsappOtpEnabled ? "email" : "text"}
                    autoComplete="username"
                    placeholder={
                      whatsappOtpEnabled ? "bilal@example.pk" : t("auth.forgot.identifierPlaceholder")
                    }
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    disabled={!hydrated || pending}
                    aria-invalid={Boolean(fields.email) || undefined}
                  />
                  {!whatsappOtpEnabled ? (
                    <FieldDescription className="flex items-center gap-1.5 text-xs">
                      <Clock aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                      <span>{t("auth.forgot.identifierHint")}</span>
                    </FieldDescription>
                  ) : null}
                  {fields.email ? <FieldError>{fields.email}</FieldError> : null}
                </Field>
                <Button type="submit" size="lg" className="h-11 w-full rounded-xl lg:h-11" disabled={!hydrated || pending}>
                  {pending ? <Spinner /> : null}
                  {t("auth.forgot.sendCode")}
                </Button>
              </form>
            )
          ) : !normalizedPhone ? (
            <form method="post" onSubmit={handlePhoneStep1} noValidate className="flex flex-col gap-5">
              <Field data-invalid={Boolean(fields.phoneNumber) || undefined}>
                <FieldLabel htmlFor="forgot-phone">{t("auth.field.phone")}</FieldLabel>
                <PkPhoneInput
                  id="forgot-phone"
                  name="phoneNumber"
                  value={phoneInput}
                  onChange={setPhoneInput}
                  disabled={!hydrated || pending}
                  invalid={Boolean(fields.phoneNumber)}
                  describedBy={fields.phoneNumber ? "forgot-phone-err" : "forgot-phone-hint"}
                />
                <FieldDescription id="forgot-phone-hint">{t("auth.field.phoneHint")}</FieldDescription>
                {fields.phoneNumber ? <FieldError id="forgot-phone-err">{fields.phoneNumber}</FieldError> : null}
              </Field>
              <Button type="submit" size="lg" className="w-full" disabled={!hydrated || pending}>
                {pending ? <Spinner /> : null}
                {t("auth.forgot.sendCode")}
              </Button>
            </form>
          ) : (
            <form method="post" onSubmit={handlePhoneStep2} noValidate className="flex flex-col gap-5">
              <WhatsappOtpCallout
                id="forgot-otp"
                phoneNumber={normalizedPhone}
                code={otpCode}
                onCodeChange={setOtpCode}
                onResend={handleResendOtp}
                cooldownSeconds={cooldown}
                resending={resending}
                disabled={!hydrated || pending}
                invalid={Boolean(fields.otp)}
                describedBy={fields.otp ? "forgot-otp-err" : undefined}
              />
              {fields.otp ? <FieldError id="forgot-otp-err">{fields.otp}</FieldError> : null}

              <FieldGroup>
                <Field data-invalid={Boolean(fields.newPassword) || undefined}>
                  <FieldLabel htmlFor="forgot-new-password">{t("auth.forgot.newPassword")}</FieldLabel>
                  <PasswordInput
                    id="forgot-new-password"
                    name="newPassword"
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    disabled={!hydrated || pending}
                    invalid={Boolean(fields.newPassword)}
                  />
                  {fields.newPassword ? <FieldError>{fields.newPassword}</FieldError> : null}
                </Field>

                <Field data-invalid={Boolean(fields.confirmPassword) || undefined}>
                  <FieldLabel htmlFor="forgot-confirm-password">
                    {t("auth.field.confirmPassword")}
                  </FieldLabel>
                  <PasswordInput
                    id="forgot-confirm-password"
                    name="confirmPassword"
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    disabled={!hydrated || pending}
                    invalid={Boolean(fields.confirmPassword)}
                  />
                  {fields.confirmPassword ? <FieldError>{fields.confirmPassword}</FieldError> : null}
                </Field>
              </FieldGroup>

              <Button type="submit" size="lg" className="w-full" disabled={!hydrated || pending}>
                {pending ? <Spinner /> : null}
                {t("auth.forgot.submit")}
              </Button>
            </form>
          )}

          {!(mode === "email" && emailSent) ? (
            <div className="text-center">
              <Link
                href="/account/login"
                className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground lg:min-h-0"
              >
                <ArrowLeft aria-hidden className="size-3.5" />
                <span>{t("auth.forgot.backToSignIn")}</span>
              </Link>
            </div>
          ) : null}
        </div>
      )}
    </AuthShell>
  );
}

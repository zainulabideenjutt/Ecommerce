"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import CircleAlert from "lucide-react/icons/circle-alert";
import ShieldCheck from "lucide-react/icons/shield-check";
import { toast } from "sonner";
import { authClient } from "@/client/auth-client";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { t } from "@/i18n";
import { formatPkMobile, normalizePkMobile } from "@/shared/phone";
import { parseAuthResponseError, syncGuestWishlistAfterAuth, toPkLocalDisplay } from "./auth-helpers";
import { AuthShell } from "./auth-shell";
import { PkPhoneInput } from "./pk-phone-input";
import { WhatsappOtpCallout } from "./whatsapp-otp-callout";

export interface VerifyPhoneViewProps {
  initialPhone: string | null;
  isSignedIn: boolean;
  initialVerified: boolean;
  initialSent: boolean;
  nextUrl: string;
}

const RESEND_COOLDOWN_SECONDS = 60;

export function VerifyPhoneView({
  initialPhone,
  isSignedIn,
  initialVerified,
  initialSent,
  nextUrl,
}: VerifyPhoneViewProps) {
  const router = useRouter();
  const queryClient = useQueryClient();

  const initialNormalized = initialPhone ? normalizePkMobile(initialPhone) : null;
  const [phoneInput, setPhoneInput] = React.useState(toPkLocalDisplay(initialNormalized));
  const [activePhone, setActivePhone] = React.useState<string | null>(initialNormalized);
  const [codeSent, setCodeSent] = React.useState(Boolean(initialSent && initialNormalized));
  const [otpCode, setOtpCode] = React.useState("");
  const [cooldown, setCooldown] = React.useState(initialSent && initialNormalized ? RESEND_COOLDOWN_SECONDS : 0);

  const [error, setError] = React.useState<string | null>(null);
  const [phoneError, setPhoneError] = React.useState<string | null>(null);
  const [otpError, setOtpError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const [resending, setResending] = React.useState(false);
  const pendingRef = React.useRef(false);
  const resendingRef = React.useRef(false);

  React.useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const sendOtp = async (phone: string): Promise<boolean> => {
    setError(null);
    const res = await fetch("/api/auth/phone-otp/send", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phoneNumber: phone, purpose: "verify" }),
    });
    if (!res.ok) {
      const mapped = await parseAuthResponseError(res);
      setError(mapped.message);
      return false;
    }
    setActivePhone(phone);
    setCodeSent(true);
    setCooldown(RESEND_COOLDOWN_SECONDS);
    return true;
  };

  const handleSendSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pendingRef.current) return;
    setPhoneError(null);
    setError(null);

    const normalized = normalizePkMobile(phoneInput);
    if (!normalized) {
      setPhoneError(t("adminOrders.server.invalidPhone"));
      return;
    }

    pendingRef.current = true;
    setPending(true);
    try {
      await sendOtp(normalized);
    } catch {
      setError(t("orders.ui.error.network"));
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  };

  const handleVerifySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePhone || pendingRef.current) return;
    setOtpError(null);
    setError(null);

    if (!/^\d{6}$/.test(otpCode.trim())) {
      setOtpError(t("auth.error.invalidOtp"));
      return;
    }

    let navigating = false;
    pendingRef.current = true;
    setPending(true);
    try {
      const res = await fetch("/api/auth/phone-otp/verify", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phoneNumber: activePhone,
          code: otpCode.trim(),
          ...(isSignedIn ? { updatePhoneNumber: true } : {}),
        }),
      });

      if (!res.ok) {
        const mapped = await parseAuthResponseError(res);
        setError(mapped.message);
        return;
      }

      await authClient.getSession({ fetchOptions: { cache: "no-store" } });
      await syncGuestWishlistAfterAuth(queryClient);
      toast.success(t("auth.otp.verified"));
      navigating = true;
      router.replace(nextUrl);
      router.refresh();
    } catch {
      setError(t("orders.ui.error.network"));
    } finally {
      if (!navigating) {
        pendingRef.current = false;
        setPending(false);
      }
    }
  };

  const handleResend = async () => {
    if (!activePhone || cooldown > 0 || resendingRef.current) return;
    resendingRef.current = true;
    setResending(true);
    try {
      await sendOtp(activePhone);
    } catch {
      setError(t("orders.ui.error.network"));
    } finally {
      resendingRef.current = false;
      setResending(false);
    }
  };

  const subtitle = activePhone
    ? t("auth.otp.subtitle", { phone: formatPkMobile(activePhone) })
    : t("auth.field.phoneHint");

  return (
    <AuthShell title={t("auth.otp.title")} subtitle={subtitle}>
      <div className="flex flex-col gap-5">
        {initialVerified && activePhone && activePhone === initialNormalized ? (
          <div className="flex items-start gap-3 rounded-xl bg-brand-soft p-4 text-sm text-brand-soft-foreground">
            <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0" />
            <div className="flex flex-col gap-1">
              <span className="font-medium">{t("auth.otp.verified")}</span>
              <span className="tabular-nums">{formatPkMobile(activePhone)}</span>
            </div>
          </div>
        ) : null}

        {error ? (
          <Alert variant="destructive">
            <CircleAlert aria-hidden />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}

        {!codeSent || !activePhone ? (
          <form onSubmit={handleSendSubmit} noValidate className="flex flex-col gap-5">
            <Field data-invalid={Boolean(phoneError) || undefined}>
              <FieldLabel htmlFor="verify-phone-input">{t("auth.field.phone")}</FieldLabel>
              <PkPhoneInput
                id="verify-phone-input"
                name="phoneNumber"
                value={phoneInput}
                onChange={setPhoneInput}
                disabled={pending}
                invalid={Boolean(phoneError)}
                describedBy={phoneError ? "verify-phone-err" : "verify-phone-hint"}
              />
              <FieldDescription id="verify-phone-hint">{t("auth.field.phoneHint")}</FieldDescription>
              {phoneError ? <FieldError id="verify-phone-err">{phoneError}</FieldError> : null}
            </Field>

            <Button type="submit" size="lg" className="w-full" disabled={pending}>
              {pending ? <Spinner /> : null}
              {t("account.verifyNow")}
            </Button>
          </form>
        ) : (
          <form onSubmit={handleVerifySubmit} noValidate className="flex flex-col gap-5">
            <WhatsappOtpCallout
              id="verify-otp-code"
              phoneNumber={activePhone}
              code={otpCode}
              onCodeChange={setOtpCode}
              onResend={handleResend}
              cooldownSeconds={cooldown}
              resending={resending}
              disabled={pending}
              invalid={Boolean(otpError)}
              describedBy={otpError ? "verify-otp-err" : undefined}
            />
            {otpError ? <FieldError id="verify-otp-err">{otpError}</FieldError> : null}

            <Button type="submit" size="lg" className="w-full" disabled={pending}>
              {pending ? <Spinner /> : null}
              {pending ? t("auth.otp.verifying") : t("auth.otp.verify")}
            </Button>

            <div className="flex items-center justify-between gap-3 text-xs">
              <button
                type="button"
                disabled={pending}
                onClick={() => {
                  setCodeSent(false);
                  setOtpCode("");
                  setOtpError(null);
                }}
                className="inline-flex min-h-11 items-center font-medium text-muted-foreground hover:text-foreground lg:min-h-0"
              >
                {t("auth.field.phone")}
              </button>
              <Link
                href={isSignedIn ? nextUrl : "/account/login"}
                className="inline-flex min-h-11 items-center font-medium text-brand hover:underline lg:min-h-0"
              >
                {isSignedIn ? t("account.nav.overview") : t("auth.tab.signIn")}
              </Link>
            </div>
          </form>
        )}
      </div>
    </AuthShell>
  );
}

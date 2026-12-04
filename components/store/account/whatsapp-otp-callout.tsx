"use client";

import * as React from "react";
import RefreshCw from "lucide-react/icons/refresh-cw";
import { WhatsAppIcon } from "@/components/store/whatsapp-icon";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { formatPkMobile } from "@/shared/phone";
import { OtpCodeInput } from "./otp-code-input";

export interface WhatsappOtpCalloutProps {
  id?: string;
  phoneNumber: string;
  code: string;
  onCodeChange: (code: string) => void;
  onResend: () => Promise<void> | void;
  cooldownSeconds: number;
  resending?: boolean;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
  className?: string;
}

export function WhatsappOtpCallout({
  id = "whatsapp-otp-code",
  phoneNumber,
  code,
  onCodeChange,
  onResend,
  cooldownSeconds,
  resending = false,
  disabled = false,
  invalid = false,
  describedBy,
  className,
}: WhatsappOtpCalloutProps) {
  const formattedPhone = formatPkMobile(phoneNumber);

  return (
    <div
      data-slot="whatsapp-otp-callout"
      className={cn(
        "flex flex-col gap-3 rounded-xl border border-brand/25 bg-surface p-4",
        className,
      )}
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden
          className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand"
        >
          <WhatsAppIcon className="size-4" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p className="text-sm leading-snug text-foreground">
            {t("auth.otp.subtitle", { phone: formattedPhone })}
          </p>
          <p className="text-xs font-medium text-brand tabular-nums">{formattedPhone}</p>
        </div>
      </div>

      <OtpCodeInput
        id={id}
        value={code}
        onChange={onCodeChange}
        disabled={disabled}
        invalid={invalid}
        describedBy={describedBy}
      />

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="text-muted-foreground tabular-nums">
          {cooldownSeconds > 0
            ? t("auth.otp.resendIn", { seconds: cooldownSeconds })
            : t("auth.otp.sent")}
        </span>
        <button
          type="button"
          disabled={cooldownSeconds > 0 || resending || disabled}
          onClick={() => void onResend()}
          className="inline-flex min-h-11 items-center gap-1.5 font-medium text-brand transition-opacity hover:underline disabled:pointer-events-none disabled:opacity-50 lg:min-h-8"
        >
          <RefreshCw aria-hidden className={cn("size-3.5", resending && "animate-spin")} />
          <span>{t("auth.otp.resend")}</span>
        </button>
      </div>
    </div>
  );
}

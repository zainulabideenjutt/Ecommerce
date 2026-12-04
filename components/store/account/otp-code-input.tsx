"use client";

import * as React from "react";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";

const OTP_LENGTH = 6;

export interface OtpCodeInputProps {
  id?: string;
  value: string;
  onChange: (code: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
  className?: string;
}

export function OtpCodeInput({
  id,
  value,
  onChange,
  disabled = false,
  invalid = false,
  describedBy,
  className,
}: OtpCodeInputProps) {
  const inputRefs = React.useRef<Array<HTMLInputElement | null>>([]);
  const digits = Array.from({ length: OTP_LENGTH }, (_, idx) => {
    const ch = value[idx];
    return ch && /\d/.test(ch) ? ch : "";
  });

  const commitDigits = (nextDigits: string[]) => {
    onChange(nextDigits.join("").slice(0, OTP_LENGTH));
  };

  const focusBox = (index: number) => {
    const clamped = Math.max(0, Math.min(OTP_LENGTH - 1, index));
    inputRefs.current[clamped]?.focus();
    inputRefs.current[clamped]?.select();
  };

  const handleChange = (index: number, raw: string) => {
    const onlyDigits = raw.replace(/\D/g, "");
    if (!onlyDigits) {
      const next = [...digits];
      next[index] = "";
      commitDigits(next);
      return;
    }

    if (onlyDigits.length > 1) {
      // Multi-digit input (e.g. mobile WhatsApp OTP autofill or paste via onChange).
      const next = [...digits];
      const start = onlyDigits.length >= OTP_LENGTH ? 0 : index;
      for (let offset = 0; offset < onlyDigits.length && start + offset < OTP_LENGTH; offset++) {
        next[start + offset] = onlyDigits[offset] ?? "";
      }
      commitDigits(next);
      const nextFocus = Math.min(OTP_LENGTH - 1, start + onlyDigits.length);
      focusBox(nextFocus);
      return;
    }

    const next = [...digits];
    next[index] = onlyDigits;
    commitDigits(next);
    if (index < OTP_LENGTH - 1) {
      focusBox(index + 1);
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace") {
      if (digits[index]) {
        e.preventDefault();
        const next = [...digits];
        next[index] = "";
        commitDigits(next);
      } else if (index > 0) {
        e.preventDefault();
        const next = [...digits];
        next[index - 1] = "";
        commitDigits(next);
        focusBox(index - 1);
      }
      return;
    }

    if (e.key === "ArrowLeft" && index > 0) {
      e.preventDefault();
      focusBox(index - 1);
      return;
    }

    if (e.key === "ArrowRight" && index < OTP_LENGTH - 1) {
      e.preventDefault();
      focusBox(index + 1);
    }
  };

  const handlePaste = (index: number, e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData("text").replace(/\D/g, "");
    if (!pasted) return;
    e.preventDefault();
    const start = pasted.length >= OTP_LENGTH ? 0 : index;
    const next = [...digits];
    for (let offset = 0; offset < pasted.length && start + offset < OTP_LENGTH; offset++) {
      next[start + offset] = pasted[offset] ?? "";
    }
    commitDigits(next);
    focusBox(Math.min(OTP_LENGTH - 1, start + pasted.length));
  };

  return (
    <div
      role="group"
      aria-label={t("auth.otp.codeLabel")}
      aria-describedby={describedBy}
      className={cn("grid grid-cols-6 gap-1.5 sm:gap-2", className)}
    >
      {digits.map((digit, index) => (
        <input
          key={index}
          ref={(el) => {
            inputRefs.current[index] = el;
          }}
          id={index === 0 ? id : undefined}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete={index === 0 ? "one-time-code" : "off"}
          maxLength={index === 0 ? OTP_LENGTH : 1}
          value={digit}
          disabled={disabled}
          aria-invalid={invalid || undefined}
          aria-label={t("auth.otp.digitAria", { index: index + 1 })}
          onChange={(e) => handleChange(index, e.target.value)}
          onKeyDown={(e) => handleKeyDown(index, e)}
          onPaste={(e) => handlePaste(index, e)}
          onFocus={(e) => e.currentTarget.select()}
          className={cn(
            "h-11 w-full rounded-lg border border-transparent bg-field text-center text-base font-semibold tabular-nums transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 dark:bg-input/30",
            invalid && "border-destructive ring-3 ring-destructive/20 dark:border-destructive/50",
          )}
        />
      ))}
    </div>
  );
}

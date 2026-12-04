"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

export interface PkPhoneInputProps {
  id: string;
  name?: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
  autoComplete?: string;
  placeholder?: string;
  className?: string;
}

export function PkPhoneInput({
  id,
  name,
  value,
  onChange,
  onBlur,
  disabled = false,
  invalid = false,
  describedBy,
  autoComplete = "tel",
  placeholder = "300 1234567",
  className,
}: PkPhoneInputProps) {
  return (
    <div
      data-slot="pk-phone-input"
      aria-invalid={invalid || undefined}
      className={cn(
        "flex h-11.5 w-full min-w-0 items-center overflow-hidden lg:h-11 rounded-lg border border-transparent bg-field transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50",
        invalid &&
          "border-destructive ring-3 ring-destructive/20 dark:border-destructive/50 dark:ring-destructive/40",
        disabled && "pointer-events-none cursor-not-allowed opacity-50",
        className,
      )}
    >
      <span
        aria-hidden
        className="flex h-full shrink-0 items-center bg-surface-mid px-4 text-sm font-medium text-muted-foreground tabular-nums select-none"
      >
        +92
      </span>
      <input
        id={id}
        name={name}
        type="tel"
        inputMode="tel"
        autoComplete={autoComplete}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        disabled={disabled}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        placeholder={placeholder}
        className="h-full w-full min-w-0 bg-transparent px-3 text-base tabular-nums outline-none placeholder:text-muted-foreground md:text-sm"
      />
    </div>
  );
}

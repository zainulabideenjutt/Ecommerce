import { Button as ButtonPart } from "@ui-sdk/react/button";
import type { ComponentProps } from "react";
import { cx } from "./cx";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "whatsapp" | "inverse";
export type ButtonSize = "md" | "lg" | "icon";

const base =
  "inline-flex items-center justify-center gap-2 rounded-(--radius-control) font-medium whitespace-nowrap no-underline cursor-pointer transition-colors duration-200 select-none " +
  "data-disabled:cursor-not-allowed data-disabled:opacity-50 data-pending:cursor-progress";

const variants: Record<ButtonVariant, string> = {
  primary: "bg-primary text-on-primary hover:bg-primary-hover",
  secondary: "border border-line-strong bg-white text-ink hover:border-primary hover:bg-primary-soft",
  ghost: "text-ink hover:bg-primary-soft",
  whatsapp: "bg-primary text-on-primary hover:bg-primary-hover",
  // White button for black sections (home hero).
  inverse: "bg-on-primary text-primary hover:bg-primary-soft",
};

const sizes: Record<ButtonSize, string> = {
  md: "min-h-11 px-4 text-[0.9375rem]",
  lg: "min-h-12 px-6 text-base",
  icon: "size-11 shrink-0",
};

export function buttonClass(variant: ButtonVariant = "primary", size: ButtonSize = "md", className?: string) {
  return cx(base, variants[variant], sizes[size], className);
}

type ButtonProps = Omit<ComponentProps<typeof ButtonPart>, "className"> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
};

export function Button({ variant, size, className, ...props }: ButtonProps) {
  return <ButtonPart {...props} className={buttonClass(variant, size, className)} />;
}

"use client";

import {
  Select as SelectRoot,
  SelectContent,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select";
import Check from "lucide-react/icons/check";
import ChevronDown from "lucide-react/icons/chevron-down";
import { inputClass } from "./input";
import { cx } from "./cx";

export interface SelectOption {
  value: string;
  label: string;
}

type SelectProps = {
  label: string;
  options: SelectOption[];
  className?: string;
  name?: string;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  value?: string | null;
  defaultValue?: string | null;
  onValueChange?: (value: string | null) => void;
};

// Single-value select with a visible label. On small touch screens it opens as a bottom sheet.
export function Select({ label, options, className, onValueChange, ...props }: SelectProps) {
  return (
    <SelectRoot<string, false> presentation="auto" {...props} onValueChange={(value) => onValueChange?.(value)}>
      <div className={cx("flex flex-col gap-1.5", className)}>
        <SelectLabel className="text-sm font-medium text-ink">{label}</SelectLabel>
        <SelectTrigger
          className={cx(
            inputClass,
            "flex items-center justify-between gap-2 text-start data-placeholder:text-muted data-open:border-primary",
          )}
        >
          <SelectValue className="truncate" />
          <ChevronDown aria-hidden className="size-4 shrink-0 text-muted" />
        </SelectTrigger>
      </div>
      <SelectContent
        className={cx(
          "z-50 min-w-(--anchor-width) overflow-y-auto rounded-(--radius-control) border border-line bg-white p-1 shadow-[0_12px_32px_-12px_rgb(22_26_46/0.35)]",
          "max-h-[min(20rem,var(--available-height))]",
          "data-[presentation=sheet]:rounded-t-(--radius-sheet) data-[presentation=sheet]:rounded-b-none data-[presentation=sheet]:p-2 data-[presentation=sheet]:pb-[max(0.5rem,env(safe-area-inset-bottom))]",
        )}
      >
        {options.map((option) => (
          <SelectItem
            key={option.value}
            value={option.value}
            className="flex min-h-11 cursor-default items-center justify-between gap-3 rounded-md px-3 text-[0.9375rem] text-ink data-highlighted:bg-primary-soft data-selected:font-semibold"
          >
            {option.label}
            <Check aria-hidden className="size-4 text-primary opacity-0 [[data-selected]>&]:opacity-100" />
          </SelectItem>
        ))}
      </SelectContent>
    </SelectRoot>
  );
}

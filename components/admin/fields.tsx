"use client";

import type { ReactNode } from "react";
import { Field, FieldContent, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";

export interface Option {
  value: string;
  label: string;
}

// shadcn Select with its label. The trigger is labelled by `id`, so tests and screen readers
// find it as a combobox named after the label.
export function OptionSelect({
  id,
  label,
  options,
  value,
  onValueChange,
  placeholder,
  disabled,
  hideLabel,
  hint,
  className,
}: {
  id: string;
  label: string;
  options: Option[];
  value: string | null | undefined;
  onValueChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  hideLabel?: boolean;
  hint?: ReactNode;
  className?: string;
}) {
  return (
    <Field className={className}>
      <FieldLabel htmlFor={id} className={cn(hideLabel && "sr-only")}>
        {label}
      </FieldLabel>
      <Select value={value ?? ""} onValueChange={onValueChange} disabled={disabled}>
        <SelectTrigger id={id} className="w-full">
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {hint ? <FieldDescription>{hint}</FieldDescription> : null}
    </Field>
  );
}

// On/off setting with its label and hint; the whole row is the tap target.
export function SwitchField({
  id,
  label,
  hint,
  checked,
  onCheckedChange,
  disabled,
}: {
  id: string;
  label: ReactNode;
  hint?: ReactNode;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    // shadcn "choice card": bordered, rounded, padded row; tinted while on.
    <FieldLabel htmlFor={id} className="*:data-[slot=field]:px-3 *:data-[slot=field]:py-2.5">
      <Field orientation="horizontal" className="min-h-11 items-center">
        <FieldContent>
          <span className="text-sm font-medium">{label}</span>
          {hint ? <FieldDescription>{hint}</FieldDescription> : null}
        </FieldContent>
        <Switch id={id} checked={checked} onCheckedChange={onCheckedChange} disabled={disabled} />
      </Field>
    </FieldLabel>
  );
}

// Several-choice chips (sizes, colours). Arrow keys move between them.
export function ChoiceChips({
  label,
  options,
  value,
  onValueChange,
  className,
}: {
  label: string;
  options: Array<Option & { swatch?: string | null }>;
  value: string[];
  onValueChange: (value: string[]) => void;
  className?: string;
}) {
  return (
    <ToggleGroup
      type="multiple"
      variant="outline"
      spacing={2}
      aria-label={label}
      value={value}
      onValueChange={onValueChange}
      className={cn("flex-wrap justify-start", className)}
    >
      {options.map((o) => (
        <ToggleGroupItem
          key={o.value}
          value={o.value}
          aria-label={o.label}
          className="px-3 border-0 bg-surface-lowest shadow-card data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
        >
          {o.swatch ? <span aria-hidden className="size-3.5 rounded-full ring-1 ring-foreground/15" style={{ backgroundColor: o.swatch }} /> : null}
          {o.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

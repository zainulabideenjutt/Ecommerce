import type { ReactNode } from "react";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";

type Issue = string | { message?: string } | undefined;

// shadcn Field: label + control + hint or error. Errors come from TanStack Form (Standard
// Schema issues) or the API. Give the control `aria-invalid` and `aria-describedby={`${id}-error`}`.
export function FormField({
  id,
  label,
  errors,
  hint,
  children,
}: {
  id: string;
  label: string;
  errors?: Issue[];
  hint?: string;
  children: ReactNode;
}) {
  const issues = (errors ?? []).map((e) => (typeof e === "string" ? { message: e } : e)).filter((e) => e?.message);
  const invalid = issues.length > 0;
  return (
    <Field data-invalid={invalid || undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      {children}
      {hint && !invalid ? <FieldDescription id={`${id}-hint`}>{hint}</FieldDescription> : null}
      {invalid ? <FieldError id={`${id}-error`} role="alert" errors={issues.slice(0, 1)} /> : null}
    </Field>
  );
}

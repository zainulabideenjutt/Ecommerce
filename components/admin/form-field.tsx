import type { ReactNode } from "react";

// Label + control + error text. Errors from TanStack Form (Standard Schema issues) or the API.
export function FormField({
  id,
  label,
  errors,
  hint,
  children,
}: {
  id: string;
  label: string;
  errors?: Array<string | { message?: string } | undefined>;
  hint?: string;
  children: ReactNode;
}) {
  const messages = (errors ?? [])
    .map((e) => (typeof e === "string" ? e : e?.message))
    .filter((m): m is string => Boolean(m));
  const unique = [...new Set(messages)];
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-ink">
        {label}
      </label>
      {children}
      {hint && unique.length === 0 ? <p className="text-sm text-muted">{hint}</p> : null}
      {unique.length > 0 ? (
        <p id={`${id}-error`} role="alert" className="text-sm text-sale">
          {unique[0]}
        </p>
      ) : null}
    </div>
  );
}

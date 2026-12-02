"use client";

import { useState } from "react";
import { ApiError } from "@/client/admin-api";

// Merges TanStack Form (Zod) errors with the API's field errors for one form.
export function useFormErrors() {
  const [fields, setFields] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  return {
    formError,
    errorsFor: (name: string, clientErrors: unknown[] = []) => [
      ...(clientErrors as Array<string | { message?: string }>),
      ...(fields[name] ?? []),
    ],
    reset() {
      setFields({});
      setFormError(null);
    },
    fromError(error: unknown) {
      if (error instanceof ApiError) {
        setFields(error.fields);
        setFormError(Object.keys(error.fields).length ? "Please check the highlighted fields." : error.message);
      } else {
        setFormError("That didn't work. Check your connection and try again.");
      }
    },
  };
}

/** Form-level onSubmit validator from a Zod schema: errors land on each field by path. */
export function schemaValidator(schema: { safeParse(value: unknown): { success: boolean; error?: { issues: Array<{ path: PropertyKey[]; message: string }> } } }) {
  return ({ value }: { value: unknown }) => {
    const result = schema.safeParse(value);
    if (result.success) return undefined;
    const fields: Record<string, string> = {};
    for (const issue of result.error!.issues) {
      const key = issue.path.map(String).join(".") || "_";
      fields[key] ??= issue.message;
    }
    return { fields };
  };
}

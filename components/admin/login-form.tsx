"use client";

import { useForm } from "@tanstack/react-form";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { z } from "zod";
import { FormField } from "@/components/admin/form-field";
import CircleAlert from "lucide-react/icons/circle-alert";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FieldGroup } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { Input } from "@/components/ui/input";
import { useHydrated } from "@/components/use-hydrated";
import { authClient } from "@/client/auth-client";

const schema = z.object({
  email: z.email("Enter the email address of your admin account").trim(),
  password: z.string().min(1, "Enter your password"),
});

function messageFor(status: number | undefined, serverMessage: string | undefined): string {
  if (status === 429) return "Too many sign-in attempts. Wait a minute, then try again.";
  if (status === 403 && serverMessage) return serverMessage;
  if (status === 401) return "That email and password don't match. Check them and try again.";
  return "We couldn't sign you in. Check your connection and try again.";
}

/** `nextUrl` is already validated by the login page (resolveAdminRedirect). */
export function LoginForm({ nextUrl = "/admin" }: { nextUrl?: string }) {
  const hydrated = useHydrated();
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  // Stays true after a successful sign-in so the button keeps its spinner
  // until the navigation to the next page finishes (the form unmounts then).
  const [redirecting, setRedirecting] = useState(false);

  const form = useForm({
    defaultValues: { email: "", password: "" },
    validators: { onSubmit: schema },
    onSubmit: async ({ value }) => {
      setFormError(null);
      const { error } = await authClient.signIn.email({ email: value.email.trim(), password: value.password });
      if (error) {
        setFormError(messageFor(error.status, error.message));
        return;
      }
      // A customer account can sign in, but has no admin access.
      const me = await fetch("/api/admin/me", { credentials: "same-origin" });
      if (!me.ok) {
        await authClient.signOut();
        setFormError("This account doesn't have access to the admin panel.");
        return;
      }
      setRedirecting(true);
      router.replace(nextUrl);
      router.refresh();
    },
  });

  return (
    <form
      method="post"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void form.handleSubmit();
      }}
    >
      <FieldGroup>
      <form.Field name="email">
        {(field) => (
          <FormField id="email" label="Email" errors={field.state.meta.errors}>
            <Input
              id="email"
              type="email"
              autoComplete="username"
              inputMode="email"
              value={field.state.value}
              onBlur={field.handleBlur}
              onChange={(e) => field.handleChange(e.target.value)}
              aria-invalid={field.state.meta.errors.length > 0 || undefined}
              aria-describedby={field.state.meta.errors.length > 0 ? "email-error" : undefined}
            />
          </FormField>
        )}
      </form.Field>

      <form.Field name="password">
        {(field) => (
          <FormField id="password" label="Password" errors={field.state.meta.errors}>
            <Input
              id="password"
              type="password"
              autoComplete="current-password"
              value={field.state.value}
              onBlur={field.handleBlur}
              onChange={(e) => field.handleChange(e.target.value)}
              aria-invalid={field.state.meta.errors.length > 0 || undefined}
              aria-describedby={field.state.meta.errors.length > 0 ? "password-error" : undefined}
            />
          </FormField>
        )}
      </form.Field>

      {formError ? (
        <Alert variant="destructive" role="alert">
          <CircleAlert />
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      ) : null}

      <form.Subscribe selector={(s) => s.isSubmitting}>
        {(isSubmitting) => {
          const busy = isSubmitting || redirecting;
          return (
            <Button type="submit" disabled={!hydrated || busy} className="w-full">
              {busy ? <Spinner /> : null}
              {busy ? "Signing in…" : "Sign in"}
            </Button>
          );
        }}
      </form.Subscribe>
      </FieldGroup>
    </form>
  );
}

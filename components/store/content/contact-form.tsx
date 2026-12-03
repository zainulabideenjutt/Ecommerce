"use client";

import * as React from "react";
import CircleCheck from "lucide-react/icons/circle-check";
import Send from "lucide-react/icons/send";
import TriangleAlert from "lucide-react/icons/triangle-alert";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { t } from "@/i18n";
import { contactInputSchema } from "@/shared/content";

type Name = "name" | "phone" | "email" | "message";
type Errors = Partial<Record<Name, string>>;
const order: Name[] = ["name", "phone", "email", "message"];

// FR-11.1: contact form. Checked here for quick feedback and again by the server
// (which also rate-limits it, NFR-7). Server field errors show under each field.
export function ContactForm() {
  const [values, setValues] = React.useState<Record<Name, string>>({ name: "", phone: "", email: "", message: "" });
  const [errors, setErrors] = React.useState<Errors>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const [sent, setSent] = React.useState(false);
  const successRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (sent) successRef.current?.focus();
  }, [sent]);

  function showErrors(next: Errors) {
    setErrors(next);
    const first = order.find((n) => next[n]);
    if (first) document.getElementById(`contact-${first}`)?.focus();
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setFormError(null);
    const parsed = contactInputSchema.safeParse(values);
    if (!parsed.success) {
      const next: Errors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as Name;
        next[key] ??= key === "phone" ? t("checkout.error.phone") : issue.message;
      }
      showErrors(next);
      return;
    }
    setErrors({});
    setPending(true);
    try {
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ ...values, email: values.email.trim() || null }),
        credentials: "same-origin",
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: { message?: string; fields?: Record<string, string | string[]> } } | null;
        const fields: Errors = {};
        for (const [k, v] of Object.entries(body?.error?.fields ?? {})) {
          if (order.includes(k as Name)) fields[k as Name] = Array.isArray(v) ? v[0] : v;
        }
        if (Object.keys(fields).length) showErrors(fields);
        else setFormError(body?.error?.message ?? t("content.ui.store.contactError"));
        return;
      }
      setSent(true);
    } catch {
      setFormError(t("orders.ui.error.network"));
    } finally {
      setPending(false);
    }
  }

  if (sent) {
    return (
      <div
        ref={successRef}
        tabIndex={-1}
        role="status"
        data-testid="contact-success"
        className="flex flex-col items-start gap-3 rounded-xl border border-success/40 bg-success-soft p-5 text-success-soft-foreground outline-none sm:p-6"
      >
        <CircleCheck aria-hidden className="size-6" />
        <h2 className="text-lg font-semibold">{t("content.ui.store.sentTitle")}</h2>
        <p className="text-sm">{t("content.ui.store.sentBody")}</p>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setValues({ name: "", phone: "", email: "", message: "" });
            setSent(false);
          }}
        >
          {t("content.ui.store.sendAnother")}
        </Button>
      </div>
    );
  }

  const set = (name: Name) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setValues((v) => ({ ...v, [name]: e.target.value }));

  return (
    <form noValidate onSubmit={onSubmit} className="flex flex-col gap-5 rounded-xl border bg-card p-4 sm:p-6">
      {formError ? (
        <div role="alert" data-testid="contact-error" className="flex items-start gap-3 rounded-lg border border-destructive/40 bg-destructive-soft p-3 text-sm text-destructive-soft-foreground">
          <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          <p>{formError}</p>
        </div>
      ) : null}
      <FieldGroup>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field data-invalid={Boolean(errors.name)}>
            <FieldLabel htmlFor="contact-name">{t("content.ui.store.name")}</FieldLabel>
            <Input id="contact-name" name="name" autoComplete="name" maxLength={80} value={values.name} aria-invalid={Boolean(errors.name)} aria-describedby={errors.name ? "contact-name-error" : undefined} onChange={set("name")} />
            {errors.name ? <FieldError id="contact-name-error">{errors.name}</FieldError> : null}
          </Field>
          <Field data-invalid={Boolean(errors.phone)}>
            <FieldLabel htmlFor="contact-phone">{t("content.ui.store.phone")}</FieldLabel>
            <Input
              id="contact-phone"
              name="phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder={t("checkout.field.phonePlaceholder")}
              maxLength={20}
              value={values.phone}
              aria-invalid={Boolean(errors.phone)}
              aria-describedby={errors.phone ? "contact-phone-error" : undefined}
              onChange={set("phone")}
            />
            {errors.phone ? <FieldError id="contact-phone-error">{errors.phone}</FieldError> : null}
          </Field>
        </div>
        <Field data-invalid={Boolean(errors.email)}>
          <FieldLabel htmlFor="contact-email">{t("content.ui.store.email")}</FieldLabel>
          <Input id="contact-email" name="email" type="email" inputMode="email" autoComplete="email" maxLength={120} value={values.email} aria-invalid={Boolean(errors.email)} aria-describedby={errors.email ? "contact-email-error" : undefined} onChange={set("email")} />
          {errors.email ? <FieldError id="contact-email-error">{errors.email}</FieldError> : null}
        </Field>
        <Field data-invalid={Boolean(errors.message)}>
          <FieldLabel htmlFor="contact-message">{t("content.ui.store.message")}</FieldLabel>
          <Textarea id="contact-message" name="message" rows={5} maxLength={2000} value={values.message} aria-invalid={Boolean(errors.message)} aria-describedby={errors.message ? "contact-message-error" : undefined} onChange={set("message")} />
          {errors.message ? <FieldError id="contact-message-error">{errors.message}</FieldError> : null}
        </Field>
      </FieldGroup>
      <Button type="submit" size="lg" disabled={pending} className="w-full sm:w-auto sm:self-start">
        {pending ? <Spinner /> : <Send aria-hidden />}
        {t("content.ui.store.send")}
      </Button>
    </form>
  );
}

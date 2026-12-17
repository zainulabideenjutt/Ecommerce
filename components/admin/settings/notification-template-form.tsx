"use client";

import { useForm, useStore } from "@tanstack/react-form";
import Eye from "lucide-react/icons/eye";
import { useRouter } from "next/navigation";
import { useRef } from "react";
import { toast } from "sonner";
import { adminNotificationsApi } from "@/client/admin-notifications";
import { schemaValidator, useFormErrors } from "@/components/admin/catalog/use-form-errors";
import { FormField } from "@/components/admin/form-field";
import { Wordmark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import {
  DEFAULT_TEMPLATES,
  NOTIFICATION_VARIABLES,
  notificationTemplateUpdateSchema,
  renderTemplate,
  type NotificationTemplateDTO,
  type NotificationVars,
} from "@/shared/notifications";

const BODY_MAX = 2000;

type Values = { isActive: boolean; subject: string; body: string };

// FR-A6.5. Built from the Stitch screen "Zain Wear — Admin Edit Message": send switch, subject (email),
// message with insertable variables and a character count, reset/save, and a live preview with sample data.
export function NotificationTemplateForm({
  template,
  sampleVars,
  from,
}: {
  template: NotificationTemplateDTO;
  sampleVars: NotificationVars;
  /** Email "From" line for the preview. */
  from: string;
}) {
  const router = useRouter();
  const errors = useFormErrors();
  const isEmail = template.channel === "email";
  const isPush = template.channel === "push";
  const hasSubject = isEmail || isPush;
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const subjectRef = useRef<HTMLInputElement>(null);
  const lastFocused = useRef<"subject" | "body">("body");

  const toInput = (v: Values) => (hasSubject ? v : { isActive: v.isActive, body: v.body });
  const form = useForm({
    defaultValues: { isActive: template.isActive, subject: template.subject, body: template.body } satisfies Values as Values,
    validators: {
      onSubmit: schemaValidator({ safeParse: (v: unknown) => notificationTemplateUpdateSchema.safeParse(toInput(v as Values)) }),
    },
    onSubmit: async ({ value }) => {
      errors.reset();
      try {
        await adminNotificationsApi.update(template.id, toInput(value));
        toast.success(t("notifications.ui.saved"));
        router.refresh();
      } catch (e) {
        errors.fromError(e);
      }
    },
  });

  const values = useStore(form.store, (s) => s.values);
  const submitting = useStore(form.store, (s) => s.isSubmitting);

  function insertVariable(name: string) {
    const token = `{{${name}}}`;
    const target = lastFocused.current === "subject" && hasSubject ? "subject" : "body";
    const el = target === "subject" ? subjectRef.current : bodyRef.current;
    const current = form.getFieldValue(target);
    const start = el?.selectionStart ?? current.length;
    const end = el?.selectionEnd ?? current.length;
    form.setFieldValue(target, current.slice(0, start) + token + current.slice(end));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + token.length, start + token.length);
    });
  }

  function resetToDefault() {
    const d = DEFAULT_TEMPLATES[template.event][template.channel];
    form.setFieldValue("body", d.body);
    if (hasSubject) form.setFieldValue("subject", d.subject);
    errors.reset();
    toast(t("notifications.ui.resetDone"));
  }

  const previewBody = renderTemplate(values.body, sampleVars);
  const previewSubject = renderTemplate(values.subject, sampleVars);

  return (
    <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void form.handleSubmit();
        }}
        className="flex min-w-0 flex-col gap-6 rounded-xl border bg-card p-6 lg:col-span-7"
      >
        <form.Field name="isActive">
          {(field) => (
            <div className="flex items-center justify-between gap-4 border-b pb-4">
              <div>
                <label htmlFor="template-active" className="block text-sm font-semibold">
                  {t("notifications.ui.sendThis")}
                </label>
                <p className="text-xs text-muted-foreground">{t(`notifications.ui.sendThisHint.${template.channel}`)}</p>
              </div>
              <span className="flex min-h-11 min-w-11 items-center justify-center">
                <Switch id="template-active" checked={field.state.value} onCheckedChange={(c) => field.handleChange(c)} />
              </span>
            </div>
          )}
        </form.Field>

        {hasSubject ? (
          <form.Field name="subject">
            {(field) => (
              <FormField
                id="template-subject"
                label={t(isPush ? "notifications.ui.pushTitle" : "notifications.ui.subject")}
                hint={t(isPush ? "notifications.ui.pushTitleHint" : "notifications.ui.subjectHint")}
                errors={errors.errorsFor("subject", field.state.meta.errors)}
              >
                <Input
                  ref={subjectRef}
                  id="template-subject"
                  autoComplete="off"
                  maxLength={200}
                  className="font-medium"
                  value={field.state.value}
                  onFocus={() => (lastFocused.current = "subject")}
                  onBlur={field.handleBlur}
                  onChange={(e) => field.handleChange(e.target.value)}
                />
              </FormField>
            )}
          </form.Field>
        ) : null}

        <form.Field name="body">
          {(field) => (
            <div className="flex flex-col gap-2">
              <FormField id="template-body" label={t("notifications.ui.body")} errors={errors.errorsFor("body", field.state.meta.errors)}>
                <Textarea
                  ref={bodyRef}
                  id="template-body"
                  rows={10}
                  maxLength={BODY_MAX}
                  className="font-mono text-sm leading-relaxed"
                  value={field.state.value}
                  onFocus={() => (lastFocused.current = "body")}
                  onBlur={field.handleBlur}
                  onChange={(e) => field.handleChange(e.target.value)}
                />
              </FormField>
              <p className="text-[11px] text-muted-foreground">{t("notifications.ui.bodyNote")}</p>
              <div className="pt-1">
                <p className="mb-2 text-xs font-medium text-muted-foreground">{t("notifications.ui.insertVariable")}</p>
                <div className="flex flex-wrap gap-1.5">
                  {NOTIFICATION_VARIABLES.map((name) => (
                    <button
                      key={name}
                      type="button"
                      aria-label={t("notifications.ui.insertLabel", { name: `{{${name}}}` })}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => insertVariable(name)}
                      className="min-h-11 rounded border bg-surface-mid px-2.5 font-mono text-xs transition-colors hover:bg-surface-high lg:min-h-8"
                    >
                      {`{{${name}}}`}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between gap-3 pt-1 text-xs text-muted-foreground">
                <span>{t(`notifications.ui.lengthHint.${template.channel}`)}</span>
                <span className="shrink-0 font-medium tabular-nums">
                  {t("notifications.ui.charCount", { count: field.state.value.length.toLocaleString("en-PK"), max: BODY_MAX.toLocaleString("en-PK") })}
                </span>
              </div>
            </div>
          )}
        </form.Field>

        {errors.formError ? (
          <p role="alert" className="text-sm text-destructive">
            {errors.formError}
          </p>
        ) : null}

        <div className="flex flex-col-reverse gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
          <Button type="button" variant="ghost" className="min-h-11 text-destructive hover:bg-destructive-soft hover:text-destructive" onClick={resetToDefault}>
            {t("notifications.ui.reset")}
          </Button>
          <Button type="submit" className="min-h-11" disabled={submitting}>
            {submitting ? (
              <>
                <Spinner /> {t("notifications.ui.saving")}
              </>
            ) : (
              t("notifications.ui.save")
            )}
          </Button>
        </div>
      </form>

      <section aria-labelledby="preview-title" className="lg:sticky lg:top-24 lg:col-span-5">
        <div className="overflow-hidden rounded-xl border bg-card">
          <div className="flex items-center justify-between gap-2 border-b bg-surface-mid px-4 py-3">
            <div className="flex items-center gap-2">
              <Eye aria-hidden className="size-4 text-brand" />
              <h2 id="preview-title" className="text-xs font-semibold tracking-wide uppercase">
                {t(`notifications.ui.preview.${template.channel}`)}
              </h2>
            </div>
            <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[10px] font-medium text-brand-soft-foreground">
              {t("notifications.ui.sampleBadge")}
            </span>
          </div>

          <div className={cn("flex flex-col gap-4 bg-surface p-4 sm:p-6", !values.isActive && "opacity-60")}>
            {isPush ? (
              <div className="flex items-start gap-3 rounded-xl border bg-card p-4 shadow-card">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/icon.svg" alt="" width={36} height={36} className="size-9 shrink-0 rounded-lg" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-muted-foreground">{sampleVars.store_name} · totbay.com</span>
                    <span className="shrink-0 text-[11px] text-muted-foreground">{t("notifications.ui.justNow")}</span>
                  </div>
                  <p data-testid="preview-subject" className="mt-1 text-sm font-semibold text-foreground">
                    {previewSubject}
                  </p>
                  <p data-testid="preview-body" className="mt-0.5 text-xs leading-relaxed text-muted-foreground break-words">
                    {previewBody}
                  </p>
                </div>
              </div>
            ) : (
              <>
                <div className="flex flex-col gap-1.5 rounded-lg border bg-card p-3.5 text-xs">
                  {isEmail ? (
                    <div className="flex items-center justify-between gap-2 text-muted-foreground">
                      <span className="min-w-0 truncate">
                        <strong className="text-foreground">{t("notifications.ui.from")}</strong> {from}
                      </span>
                      <span className="shrink-0">{t("notifications.ui.justNow")}</span>
                    </div>
                  ) : null}
                  <div className="flex items-center justify-between gap-2 text-muted-foreground">
                    <span className="min-w-0 truncate">
                      <strong className="text-foreground">{t("notifications.ui.to")}</strong>{" "}
                      {isEmail ? "ayesha.khan@example.com" : "+92 300 1234567"}
                    </span>
                    {!isEmail ? <span className="shrink-0">{t("notifications.ui.justNow")}</span> : null}
                  </div>
                  {isEmail ? (
                    <p data-testid="preview-subject" className="border-t pt-2 text-sm font-semibold text-foreground">
                      {t("notifications.ui.subjectLine")} {previewSubject}
                    </p>
                  ) : null}
                </div>

                <div className="flex flex-col gap-4 rounded-lg border bg-card p-5 text-xs leading-relaxed sm:p-6">
                  {isEmail ? (
                    <div className="flex items-center justify-between border-b pb-3">
                      <Wordmark name={sampleVars.store_name} className="text-sm" />
                      <span className="font-medium text-brand">Pakistan</span>
                    </div>
                  ) : null}
                  <p data-testid="preview-body" className="break-words whitespace-pre-line">
                    {previewBody}
                  </p>
                </div>
              </>
            )}
            {!values.isActive ? <p className="text-xs text-muted-foreground">{t("notifications.ui.offNote")}</p> : null}
          </div>

          <p className="border-t bg-card px-4 py-2.5 text-center text-[11px] text-muted-foreground">{t("notifications.ui.sampleNote")}</p>
        </div>
      </section>
    </div>
  );
}

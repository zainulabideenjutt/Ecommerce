"use client";

import { useForm } from "@tanstack/react-form";
import Bell from "lucide-react/icons/bell";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { parseRupees, rupeesText } from "@/client/admin-api";
import { adminReturnsApi } from "@/client/admin-returns";
import { useFormErrors } from "@/components/admin/catalog/use-form-errors";
import { OptionSelect } from "@/components/admin/fields";
import { FormField } from "@/components/admin/form-field";
import { Button } from "@/components/ui/button";
import { FieldGroup } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { t } from "@/i18n";
import { formatPKR } from "@/shared/money";
import { REFUND_METHODS, refundSchema, type RefundMethod } from "@/shared/returns";

type Values = { amount: string; method: RefundMethod; referenceNumber: string; note: string };

const toInput = (v: Values) => ({ amount: parseRupees(v.amount), method: v.method, referenceNumber: v.referenceNumber, note: v.note.trim() || null });

// FR-R.3, FR-A3.5: record the refund that was sent; the server checks the order is back and paid,
// caps the amount, moves it to Refunded and messages the customer.
export function RefundForm({
  orderId,
  refundable,
  suggested,
  defaultMethod,
}: {
  orderId: number;
  refundable: number;
  suggested: number;
  defaultMethod: RefundMethod;
}) {
  const router = useRouter();
  const errors = useFormErrors();
  const form = useForm({
    defaultValues: { amount: rupeesText(suggested), method: defaultMethod, referenceNumber: "", note: "" } as Values,
    validators: {
      onSubmit: ({ value }) => {
        const fields: Record<string, string> = {};
        const amount = parseRupees(value.amount);
        if (amount === null || Number.isNaN(amount) || amount <= 0) fields.amount = t("returns.ui.refund.amountInvalid");
        else if (amount > refundable) fields.amount = t("returns.server.refundTooMuch", { max: formatPKR(refundable) });
        const parsed = refundSchema.safeParse(toInput(value));
        if (!parsed.success) for (const issue of parsed.error.issues) fields[String(issue.path[0] ?? "_")] ??= issue.message;
        return Object.keys(fields).length ? { fields } : undefined;
      },
    },
    onSubmit: async ({ value }) => {
      errors.reset();
      try {
        await adminReturnsApi.refund(orderId, refundSchema.parse(toInput(value)));
        toast.success(t("returns.ui.refund.saved"));
        router.push(`/admin/orders/${orderId}`);
        router.refresh();
      } catch (e) {
        errors.fromError(e);
      }
    },
  });

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void form.handleSubmit();
      }}
    >
      <FieldGroup className="gap-5">
        <form.Field name="amount">
          {(field) => (
            <FormField id="refund-amount" label={t("returns.ui.refund.amount")} hint={t("returns.ui.refund.amountHint", { max: formatPKR(refundable) })} errors={errors.errorsFor("amount", field.state.meta.errors)}>
              <Input id="refund-amount" inputMode="decimal" className="h-11 lg:h-10" value={field.state.value} onBlur={field.handleBlur} onChange={(e) => field.handleChange(e.target.value)} />
            </FormField>
          )}
        </form.Field>
        <form.Field name="method">
          {(field) => (
            <OptionSelect
              id="refund-method"
              label={t("returns.ui.refund.method")}
              value={field.state.value}
              onValueChange={(v) => field.handleChange(v as RefundMethod)}
              options={REFUND_METHODS.map((m) => ({ value: m, label: t(`returns.refundMethod.${m}`) }))}
            />
          )}
        </form.Field>
        <form.Field name="referenceNumber">
          {(field) => (
            <FormField id="refund-reference" label={t("returns.ui.refund.reference")} errors={errors.errorsFor("referenceNumber", field.state.meta.errors)}>
              <Input
                id="refund-reference"
                className="h-11 lg:h-10"
                maxLength={80}
                placeholder={t("returns.ui.refund.referencePlaceholder")}
                value={field.state.value}
                onBlur={field.handleBlur}
                onChange={(e) => field.handleChange(e.target.value)}
              />
            </FormField>
          )}
        </form.Field>
        <form.Field name="note">
          {(field) => (
            <FormField id="refund-note" label={t("returns.ui.refund.note")} errors={errors.errorsFor("note", field.state.meta.errors)}>
              <Textarea id="refund-note" rows={3} maxLength={500} placeholder={t("returns.ui.refund.notePlaceholder")} value={field.state.value} onBlur={field.handleBlur} onChange={(e) => field.handleChange(e.target.value)} />
            </FormField>
          )}
        </form.Field>
        <p className="flex items-start gap-2.5 rounded-lg border bg-surface p-3 text-xs text-muted-foreground">
          <Bell aria-hidden className="mt-0.5 size-4 shrink-0" />
          {t("returns.ui.refund.notifyNote")}
        </p>
        {errors.formError ? (
          <p role="alert" className="text-sm text-destructive">
            {errors.formError}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          <form.Subscribe selector={(s) => s.isSubmitting}>
            {(busy) => (
              <Button type="submit" className="h-11 lg:h-10" disabled={busy}>
                {busy ? <Spinner /> : null}
                {t("returns.ui.refund.save")}
              </Button>
            )}
          </form.Subscribe>
          <Button asChild variant="ghost" className="h-11 lg:h-10">
            <Link href={`/admin/orders/${orderId}`}>{t("returns.ui.cancel")}</Link>
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}

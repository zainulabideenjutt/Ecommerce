"use client";

import { useForm } from "@tanstack/react-form";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { ApiError } from "@/client/admin-api";
import { adminOrdersApi } from "@/client/admin-orders";
import { FormField } from "@/components/admin/form-field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { FieldGroup } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { t } from "@/i18n";
import { addBlacklistSchema } from "@/shared/admin-orders";
import { displayPhone } from "@/shared/phone";

// FR-A4.2: block a phone number from COD (Staff or Admin).
export function BlacklistForm() {
  const router = useRouter();
  const [serverErrors, setServerErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const form = useForm({
    defaultValues: { phone: "", reason: "" },
    validators: { onSubmit: addBlacklistSchema },
    onSubmit: async ({ value }) => {
      setServerErrors({});
      setFormError(null);
      try {
        const entry = await adminOrdersApi.addToBlacklist(value);
        toast.success(t("adminOrders.ui.blacklistPage.addedToast", { phone: displayPhone(entry?.phone ?? value.phone) }));
        router.push("/admin/blacklist");
        router.refresh();
      } catch (e) {
        if (e instanceof ApiError) {
          setServerErrors(e.fields);
          setFormError(Object.keys(e.fields).length ? null : e.message);
        } else setFormError(t("adminOrders.ui.actionFailed"));
      }
    },
  });

  const errorsFor = (name: "phone" | "reason", client: unknown[]) => [...(client as Array<string | { message?: string }>), ...(serverErrors[name] ?? [])];

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void form.handleSubmit();
      }}
      className="flex flex-col gap-6"
    >
      <Card>
        <CardContent>
          <FieldGroup>
            <form.Field name="phone">
              {(field) => (
                <FormField id="bl-phone" label={t("adminOrders.ui.blacklistPage.phone")} hint={t("adminOrders.ui.blacklistPage.phoneHint")} errors={errorsFor("phone", field.state.meta.errors)}>
                  <Input id="bl-phone" type="tel" inputMode="tel" autoComplete="off" placeholder="03XX XXXXXXX" value={field.state.value} onBlur={field.handleBlur} onChange={(e) => field.handleChange(e.target.value)} />
                </FormField>
              )}
            </form.Field>
            <form.Field name="reason">
              {(field) => (
                <FormField id="bl-reason" label={t("adminOrders.ui.reason")} errors={errorsFor("reason", field.state.meta.errors)}>
                  <Textarea id="bl-reason" rows={3} maxLength={300} placeholder={t("adminOrders.ui.blacklist.reasonPlaceholder")} value={field.state.value} onBlur={field.handleBlur} onChange={(e) => field.handleChange(e.target.value)} />
                </FormField>
              )}
            </form.Field>
          </FieldGroup>
        </CardContent>
      </Card>
      {formError ? (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      ) : null}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" asChild>
          <Link href="/admin/blacklist">{t("adminOrders.ui.blacklistPage.cancel")}</Link>
        </Button>
        <form.Subscribe selector={(s) => s.isSubmitting}>
          {(submitting) => (
            <Button type="submit" disabled={submitting}>
              {submitting ? <Spinner /> : null}
              {t("adminOrders.ui.blacklist.submit")}
            </Button>
          )}
        </form.Subscribe>
      </div>
    </form>
  );
}

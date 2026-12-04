"use client";

import ShieldAlert from "lucide-react/icons/shield-alert";
import UserRoundX from "lucide-react/icons/user-round-x";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { adminFetch, ApiError } from "@/client/admin-api";
import { SwitchField } from "@/components/admin/fields";
import { FormField } from "@/components/admin/form-field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FieldGroup } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { t } from "@/i18n";
import type { AdminCustomerDetail, AdminCustomerUpdateInput } from "@/shared/admin-customers";
import { canToggleCodBlock, CUSTOMER_COPY } from "./customer-helpers";

export function CustomerControlsForm({ customer }: { customer: AdminCustomerDetail }) {
  const router = useRouter();
  const hasPhone = canToggleCodBlock(customer);

  const [codBlocked, setCodBlocked] = useState(customer.codBlocked);
  const [codBlockReason, setCodBlockReason] = useState(customer.codBlockReason ?? "");
  const [banned, setBanned] = useState(customer.banned);
  const [banReason, setBanReason] = useState(customer.banReason ?? "");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  // The save button only appears once there is something to save.
  const dirty =
    codBlocked !== customer.codBlocked ||
    banned !== customer.banned ||
    (codBlocked && codBlockReason !== (customer.codBlockReason ?? "")) ||
    (banned && banReason !== (customer.banReason ?? ""));

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    setFieldErrors({});

    const payload: AdminCustomerUpdateInput = {
      banned,
      banReason: banned ? banReason.trim() || null : null,
      ...(hasPhone
        ? {
            codBlocked,
            codBlockReason: codBlocked ? codBlockReason.trim() || null : null,
          }
        : {}),
    };

    try {
      await adminFetch<AdminCustomerDetail>(`/customers/${encodeURIComponent(customer.id)}`, {
        method: "PATCH",
        json: payload,
      });
      toast.success(t("admin.customers.detail.updated"));
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) {
        setFieldErrors(err.fields);
        setFormError(err.message);
      } else {
        setFormError(t("content.ui.error"));
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle>
            <h2 className="text-sm tracking-wider uppercase">{t("admin.customers.detail.controlsTitle")}</h2>
          </CardTitle>
          <ShieldAlert aria-hidden className="size-4 text-muted-foreground" />
        </div>
      </CardHeader>
      <CardContent>
        <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-5" noValidate>
          <FieldGroup>
            <div className="rounded-xl bg-surface p-3.5">
              <SwitchField
                id="customer-cod-blocked"
                label={t("admin.customers.detail.codBlockToggle")}
                hint={hasPhone ? t("admin.customers.detail.codBlockHint") : CUSTOMER_COPY.noPhoneCodHint}
                checked={codBlocked}
                disabled={!hasPhone || saving}
                onCheckedChange={setCodBlocked}
              />
              {fieldErrors.codBlocked?.length ? (
                <p role="alert" className="mt-1.5 text-xs text-destructive">
                  {fieldErrors.codBlocked[0]}
                </p>
              ) : null}
              {hasPhone && codBlocked ? (
                <div className="mt-3">
                  <FormField
                    id="customer-cod-reason"
                    label={CUSTOMER_COPY.codReasonLabel}
                    errors={fieldErrors.codBlockReason}
                  >
                    <Input
                      id="customer-cod-reason"
                      value={codBlockReason}
                      maxLength={300}
                      disabled={saving}
                      placeholder={CUSTOMER_COPY.codReasonPlaceholder}
                      onChange={(e) => setCodBlockReason(e.target.value)}
                    />
                  </FormField>
                </div>
              ) : null}
            </div>

            <div>
              <Button
                id="customer-banned"
                type="button"
                role="switch"
                aria-checked={banned}
                aria-describedby="customer-banned-hint"
                disabled={saving}
                onClick={() => setBanned((value) => !value)}
                className="h-11 w-full bg-destructive-soft font-semibold text-destructive-soft-foreground hover:bg-destructive-soft/80 aria-checked:bg-destructive aria-checked:text-primary-foreground"
              >
                <UserRoundX aria-hidden />
                {t("admin.customers.detail.banToggle")}
              </Button>
              <p id="customer-banned-hint" className="sr-only">
                {CUSTOMER_COPY.banHint}
              </p>
              {fieldErrors.banned?.length ? (
                <p role="alert" className="mt-1.5 text-xs text-destructive">
                  {fieldErrors.banned[0]}
                </p>
              ) : null}
              {banned ? (
                <div className="mt-3">
                  <FormField
                    id="customer-ban-reason"
                    label={t("admin.customers.detail.banReason")}
                    errors={fieldErrors.banReason}
                  >
                    <Input
                      id="customer-ban-reason"
                      value={banReason}
                      maxLength={300}
                      disabled={saving}
                      placeholder={CUSTOMER_COPY.banReasonPlaceholder}
                      onChange={(e) => setBanReason(e.target.value)}
                    />
                  </FormField>
                </div>
              ) : null}
            </div>
          </FieldGroup>

          {formError ? (
            <p role="alert" className="text-sm text-destructive">
              {formError}
            </p>
          ) : null}

          {dirty ? (
            <Button type="submit" disabled={saving} className="w-full">
              {saving ? <Spinner /> : null}
              {saving ? t("content.ui.saving") : t("admin.customers.detail.saveControls")}
            </Button>
          ) : null}
        </form>
      </CardContent>
    </Card>
  );
}

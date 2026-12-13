"use client";

import ShieldAlert from "lucide-react/icons/shield-alert";
import UserRoundX from "lucide-react/icons/user-round-x";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { adminFetch, ApiError } from "@/client/admin-api";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { SwitchField } from "@/components/admin/fields";
import { FormField } from "@/components/admin/form-field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { t } from "@/i18n";
import type { AdminCustomerDetail, AdminCustomerUpdateInput } from "@/shared/admin-customers";
import { canToggleCodBlock, CUSTOMER_COPY } from "./customer-helpers";

// FR-A4.2. Blocking the account is an action of its own, done straight from its dialog; only the COD
// switch is a setting that needs saving.
export function CustomerControlsForm({ customer }: { customer: AdminCustomerDetail }) {
  const router = useRouter();
  const hasPhone = canToggleCodBlock(customer);

  const [codBlocked, setCodBlocked] = useState(customer.codBlocked);
  const [codBlockReason, setCodBlockReason] = useState(customer.codBlockReason ?? "");
  const [banReason, setBanReason] = useState("");
  const [saving, setSaving] = useState<"cod" | "unban" | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  // The save button only appears once there is something to save.
  const dirty = codBlocked !== customer.codBlocked || (codBlocked && codBlockReason !== (customer.codBlockReason ?? ""));

  const update = (json: AdminCustomerUpdateInput) =>
    adminFetch<AdminCustomerDetail>(`/customers/${encodeURIComponent(customer.id)}`, { method: "PATCH", json });

  async function run(kind: "cod" | "unban", json: AdminCustomerUpdateInput, done: string) {
    setSaving(kind);
    setFormError(null);
    setFieldErrors({});
    try {
      await update(json);
      toast.success(done);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) setFieldErrors(err.fields);
      setFormError(err instanceof ApiError ? err.message : t("content.ui.error"));
    } finally {
      setSaving(null);
    }
  }

  async function ban() {
    try {
      await update({ banned: true, banReason: banReason.trim() || null });
    } catch (err) {
      throw new Error(err instanceof ApiError ? err.message : t("content.ui.error"));
    }
    toast.success(t("admin.customers.detail.bannedDone"));
    setBanReason("");
    router.refresh();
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
      <CardContent className="flex flex-col gap-5">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run("cod", { codBlocked, codBlockReason: codBlocked ? codBlockReason.trim() || null : null }, t("admin.customers.detail.updated"));
          }}
          className="rounded-xl bg-surface p-3.5"
          noValidate
        >
          <SwitchField
            id="customer-cod-blocked"
            label={t("admin.customers.detail.codBlockToggle")}
            hint={hasPhone ? t("admin.customers.detail.codBlockHint") : CUSTOMER_COPY.noPhoneCodHint}
            checked={codBlocked}
            disabled={!hasPhone || saving !== null}
            onCheckedChange={setCodBlocked}
          />
          {fieldErrors.codBlocked?.length ? (
            <p role="alert" className="mt-1.5 text-xs text-destructive">
              {fieldErrors.codBlocked[0]}
            </p>
          ) : null}
          {hasPhone && codBlocked ? (
            <div className="mt-3">
              <FormField id="customer-cod-reason" label={CUSTOMER_COPY.codReasonLabel} errors={fieldErrors.codBlockReason}>
                <Input
                  id="customer-cod-reason"
                  value={codBlockReason}
                  maxLength={300}
                  disabled={saving !== null}
                  placeholder={CUSTOMER_COPY.codReasonPlaceholder}
                  onChange={(e) => setCodBlockReason(e.target.value)}
                />
              </FormField>
            </div>
          ) : null}
          {dirty ? (
            <Button type="submit" disabled={saving !== null} className="mt-3 h-11 w-full lg:h-10">
              {saving === "cod" ? <Spinner /> : null}
              {saving === "cod" ? t("content.ui.saving") : t("admin.customers.detail.saveCod")}
            </Button>
          ) : null}
        </form>

        {customer.banned ? (
          <div className="flex flex-col gap-3 rounded-xl bg-destructive-soft p-3.5 text-sm text-destructive-soft-foreground" data-testid="customer-banned">
            <div>
              <p className="font-semibold">{t("admin.customers.detail.banned")}</p>
              {customer.banReason ? <p className="mt-0.5 break-words">{customer.banReason}</p> : null}
            </div>
            <Button
              type="button"
              variant="secondary"
              disabled={saving !== null}
              onClick={() => void run("unban", { banned: false }, t("admin.customers.detail.unbannedDone"))}
              className="h-11 w-full lg:h-10"
            >
              {saving === "unban" ? <Spinner /> : null}
              {t("admin.customers.detail.unban")}
            </Button>
          </div>
        ) : (
          <ConfirmDialog
            trigger={
              <Button
                type="button"
                disabled={saving !== null}
                className="h-11 w-full bg-destructive-soft font-semibold text-destructive-soft-foreground hover:bg-destructive-soft/80"
              >
                <UserRoundX aria-hidden />
                {t("admin.customers.detail.banToggle")}
              </Button>
            }
            title={t("admin.customers.detail.banTitle", { name: customer.name })}
            description={t("admin.customers.detail.banBody")}
            confirmLabel={t("admin.customers.detail.banConfirm")}
            pendingLabel={t("admin.customers.detail.banPending")}
            danger
            onConfirm={ban}
          >
            <FormField id="customer-ban-reason" label={t("admin.customers.detail.banReason")}>
              <Input
                id="customer-ban-reason"
                value={banReason}
                maxLength={300}
                placeholder={CUSTOMER_COPY.banReasonPlaceholder}
                onChange={(e) => setBanReason(e.target.value)}
              />
            </FormField>
          </ConfirmDialog>
        )}

        {formError ? (
          <p role="alert" className="text-sm text-destructive">
            {formError}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}

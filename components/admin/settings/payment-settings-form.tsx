"use client";

import { useForm } from "@tanstack/react-form";
import Banknote from "lucide-react/icons/banknote";
import Lock from "lucide-react/icons/lock";
import Smartphone from "lucide-react/icons/smartphone";
import Wallet from "lucide-react/icons/wallet";
import { useRouter } from "next/navigation";
import { type ComponentType, type ReactNode, useState } from "react";
import { toast } from "sonner";
import { adminFetch } from "@/client/admin-api";
import { useFormErrors } from "@/components/admin/catalog/use-form-errors";
import { SaveBar } from "@/components/admin/content/save-bar";
import { FormField } from "@/components/admin/form-field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import type { AdminPaymentSettingsDTO } from "@/shared/payments";
import {
  buildPaymentSettingsPayload,
  emptySecretInput,
  initialPaymentFormValues,
  mapPaymentApiError,
  PAYMENT_COPY,
  type SecretFieldInput,
  validatePaymentForm,
} from "./payment-helpers";

export { validatePaymentForm };

function SecretInputField({
  id,
  label,
  type,
  isSet,
  masked,
  fieldState,
  errors,
  onChange,
}: {
  id: string;
  label: string;
  type: "text" | "password";
  isSet: boolean;
  masked?: string | null;
  fieldState: SecretFieldInput;
  errors: Array<string | { message?: string } | undefined>;
  onChange: (next: SecretFieldInput) => void;
}) {
  const hint = fieldState.clear
    ? PAYMENT_COPY.willClearHint
    : isSet && masked
      ? PAYMENT_COPY.currentMaskedHint.replace("{masked}", masked)
      : undefined;
  const hasError = errors.some((e) => (typeof e === "string" ? Boolean(e) : Boolean(e?.message)));

  return (
    <FormField id={id} label={label} hint={hint} errors={errors}>
      <div className="flex items-center gap-2">
        <Input
          id={id}
          type={type}
          autoComplete="off"
          disabled={fieldState.clear}
          aria-invalid={hasError || undefined}
          placeholder={isSet ? t("admin.settings.payments.secretPlaceholder") : PAYMENT_COPY.enterValuePlaceholder}
          value={fieldState.value}
          className={type === "text" ? "font-mono" : undefined}
          onChange={(e) => onChange({ value: e.target.value, clear: false })}
        />
        {isSet ? (
          <Button
            type="button"
            variant={fieldState.clear ? "secondary" : "outline"}
            size="sm"
            onClick={() => onChange({ value: "", clear: !fieldState.clear })}
          >
            {fieldState.clear ? PAYMENT_COPY.undoClear : PAYMENT_COPY.clearSecret}
          </Button>
        ) : null}
      </div>
    </FormField>
  );
}

function MethodHeader({
  icon: Icon,
  tone,
  title,
  description,
  configured,
  toggle,
}: {
  icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  tone: "brand" | "muted";
  title: string;
  description: string;
  /** Undefined hides the credential status pill. */
  configured?: boolean;
  toggle: ReactNode;
}) {
  return (
    <div className="flex items-start gap-4">
      <div
        className={cn(
          "flex size-12 shrink-0 items-center justify-center rounded-xl",
          tone === "brand" ? "bg-brand-container text-brand-container-foreground" : "bg-surface-mid text-foreground",
        )}
      >
        <Icon aria-hidden className="size-5" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
          {configured === undefined ? null : configured ? (
            <Badge className="bg-brand-container text-brand-container-foreground">
              <span aria-hidden className="size-1.5 rounded-full bg-current" />
              {t("admin.settings.payments.secretConfigured")}
            </Badge>
          ) : (
            <Badge className="bg-surface-mid text-muted-foreground">{PAYMENT_COPY.notConfigured}</Badge>
          )}
        </div>
        <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>
      </div>
      <div className="flex min-h-11 shrink-0 items-center">{toggle}</div>
    </div>
  );
}

function EncryptedNote({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg bg-surface px-4 py-1">
      <p className="flex min-h-11 items-center gap-2 text-xs text-muted-foreground">
        <Lock aria-hidden className="size-4 shrink-0 text-brand" />
        {PAYMENT_COPY.encryptedNote}
      </p>
      {children}
    </div>
  );
}

function SandboxToggle({ id, checked, onChange }: { id: string; checked: boolean; onChange: (next: boolean) => void }) {
  return (
    <label htmlFor={id} className="flex min-h-11 items-center gap-2 text-xs font-medium text-muted-foreground" title={PAYMENT_COPY.sandboxHint}>
      {PAYMENT_COPY.sandbox}
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </label>
  );
}

export function PaymentSettingsForm({
  initial,
  openParcelText,
  summaries,
}: {
  initial: AdminPaymentSettingsDTO;
  openParcelText: string;
  /** Read-only delivery and coupon cards shown above the save bar. */
  summaries?: ReactNode;
}) {
  const router = useRouter();
  const errors = useFormErrors();
  const [dto, setDto] = useState<AdminPaymentSettingsDTO>(initial);

  const form = useForm({
    defaultValues: initialPaymentFormValues(initial),
    validators: { onSubmit: validatePaymentForm },
    onSubmit: async ({ value }) => {
      errors.reset();
      try {
        const updated = await adminFetch<AdminPaymentSettingsDTO>("/settings/payments", {
          method: "PUT",
          json: buildPaymentSettingsPayload(value),
        });
        setDto(updated);
        form.setFieldValue("jazzcashMerchantId", emptySecretInput());
        form.setFieldValue("jazzcashPassword", emptySecretInput());
        form.setFieldValue("jazzcashIntegritySalt", emptySecretInput());
        form.setFieldValue("easypaisaStoreId", emptySecretInput());
        form.setFieldValue("easypaisaHashKey", emptySecretInput());
        form.setFieldValue("easypaisaAccountNum", emptySecretInput());
        form.setFieldValue("easypaisaUsername", emptySecretInput());
        form.setFieldValue("easypaisaPassword", emptySecretInput());
        toast.success(t("admin.settings.payments.saved"));
        router.refresh();
      } catch (err) {
        errors.fromError(mapPaymentApiError(err));
      }
    },
  });

  const jcConfigured = dto.jazzcash.merchantIdSet && dto.jazzcash.passwordSet && dto.jazzcash.integritySaltSet;
  const epConfigured =
    dto.easypaisa.storeIdSet && dto.easypaisa.hashKeySet && dto.easypaisa.accountNumSet && dto.easypaisa.usernameSet && dto.easypaisa.passwordSet;

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void form.handleSubmit();
      }}
      className="flex flex-col gap-6"
    >
      {/* 1. Cash on Delivery (COD) */}
      <Card>
        <CardContent className="flex flex-col gap-6 lg:px-8 lg:py-4">
          <MethodHeader
            icon={Banknote}
            tone="brand"
            title={t("admin.settings.payments.codCard")}
            description={PAYMENT_COPY.codSubtitle}
            toggle={
              <form.Field name="codEnabled">
                {(field) => (
                  <Switch
                    aria-label={t("admin.settings.payments.codEnabled")}
                    id="payments-cod-enabled"
                    checked={field.state.value}
                    onCheckedChange={field.handleChange}
                  />
                )}
              </form.Field>
            }
          />
          <div className="grid gap-4 md:grid-cols-2">
            <form.Subscribe selector={(s) => s.values.codEnabled}>
              {(codEnabled) => (
                <form.Field name="codMaxText">
                  {(field) => {
                    const errs = errors.errorsFor("codMaxText", field.state.meta.errors);
                    return (
                      <FormField
                        id="payments-cod-max"
                        label={t("admin.settings.payments.codMax")}
                        hint={PAYMENT_COPY.codMaxHint}
                        errors={errs}
                      >
                        <InputGroup data-disabled={!codEnabled || undefined}>
                          <InputGroupAddon>
                            <InputGroupText>Rs.</InputGroupText>
                          </InputGroupAddon>
                          <InputGroupInput
                            id="payments-cod-max"
                            inputMode="decimal"
                            autoComplete="off"
                            placeholder="15000"
                            disabled={!codEnabled}
                            aria-invalid={errs.length > 0 || undefined}
                            value={field.state.value}
                            onBlur={field.handleBlur}
                            onChange={(e) => field.handleChange(e.target.value)}
                          />
                        </InputGroup>
                      </FormField>
                    );
                  }}
                </form.Field>
              )}
            </form.Subscribe>
            <FormField id="payments-open-parcel" label={PAYMENT_COPY.openParcelLabel} hint={PAYMENT_COPY.openParcelHint} errors={[]}>
              <Input id="payments-open-parcel" readOnly value={openParcelText} />
            </FormField>
          </div>
        </CardContent>
      </Card>

      {/* 2. JazzCash */}
      <Card>
        <CardContent className="flex flex-col gap-6 lg:px-8 lg:py-4">
          <MethodHeader
            icon={Wallet}
            tone="muted"
            title={t("admin.settings.payments.jazzcashCard")}
            description={PAYMENT_COPY.jazzcashSubtitle}
            configured={jcConfigured}
            toggle={
              <form.Field name="jazzcashEnabled">
                {(field) => (
                  <Switch
                    aria-label={t("admin.settings.payments.jazzcashEnabled")}
                    id="payments-jazzcash-enabled"
                    checked={field.state.value}
                    onCheckedChange={field.handleChange}
                  />
                )}
              </form.Field>
            }
          />
          <div className="grid gap-4 md:grid-cols-3">
              <form.Field name="jazzcashMerchantId">
                {(field) => (
                  <SecretInputField
                    id="payments-jazzcash-merchant-id"
                    label={t("admin.settings.payments.jazzcashMerchantId")}
                    type="text"
                    isSet={dto.jazzcash.merchantIdSet}
                    masked={dto.jazzcash.merchantIdMasked}
                    fieldState={field.state.value}
                    errors={errors.errorsFor("jazzcashMerchantId", field.state.meta.errors)}
                    onChange={field.handleChange}
                  />
                )}
              </form.Field>

              <form.Field name="jazzcashPassword">
                {(field) => (
                  <SecretInputField
                    id="payments-jazzcash-password"
                    label={t("admin.settings.payments.jazzcashPassword")}
                    type="password"
                    isSet={dto.jazzcash.passwordSet}
                    fieldState={field.state.value}
                    errors={errors.errorsFor("jazzcashPassword", field.state.meta.errors)}
                    onChange={field.handleChange}
                  />
                )}
              </form.Field>

              <form.Field name="jazzcashIntegritySalt">
                {(field) => (
                  <SecretInputField
                    id="payments-jazzcash-salt"
                    label={t("admin.settings.payments.jazzcashIntegritySalt")}
                    type="password"
                    isSet={dto.jazzcash.integritySaltSet}
                    fieldState={field.state.value}
                    errors={errors.errorsFor("jazzcashIntegritySalt", field.state.meta.errors)}
                    onChange={field.handleChange}
                  />
                )}
              </form.Field>
          </div>
          <EncryptedNote>
            <form.Field name="jazzcashSandbox">
              {(field) => (
                <SandboxToggle id="payments-jazzcash-sandbox" checked={field.state.value} onChange={field.handleChange} />
              )}
            </form.Field>
          </EncryptedNote>
        </CardContent>
      </Card>

      {/* 3. Easypaisa */}
      <Card>
        <CardContent className="flex flex-col gap-6 lg:px-8 lg:py-4">
          <MethodHeader
            icon={Smartphone}
            tone="muted"
            title={t("admin.settings.payments.easypaisaCard")}
            description={PAYMENT_COPY.easypaisaSubtitle}
            configured={epConfigured}
            toggle={
              <form.Field name="easypaisaEnabled">
                {(field) => (
                  <Switch
                    aria-label={t("admin.settings.payments.easypaisaEnabled")}
                    id="payments-easypaisa-enabled"
                    checked={field.state.value}
                    onCheckedChange={field.handleChange}
                  />
                )}
              </form.Field>
            }
          />
          <div className="grid gap-4 md:grid-cols-2">
              <form.Field name="easypaisaStoreId">
                {(field) => (
                  <SecretInputField
                    id="payments-easypaisa-store-id"
                    label={t("admin.settings.payments.easypaisaStoreId")}
                    type="text"
                    isSet={dto.easypaisa.storeIdSet}
                    masked={dto.easypaisa.storeIdMasked}
                    fieldState={field.state.value}
                    errors={errors.errorsFor("easypaisaStoreId", field.state.meta.errors)}
                    onChange={field.handleChange}
                  />
                )}
              </form.Field>

              <form.Field name="easypaisaHashKey">
                {(field) => (
                  <SecretInputField
                    id="payments-easypaisa-hash-key"
                    label={t("admin.settings.payments.easypaisaHashKey")}
                    type="password"
                    isSet={dto.easypaisa.hashKeySet}
                    fieldState={field.state.value}
                    errors={errors.errorsFor("easypaisaHashKey", field.state.meta.errors)}
                    onChange={field.handleChange}
                  />
                )}
              </form.Field>

              <form.Field name="easypaisaAccountNum">
                {(field) => (
                  <SecretInputField
                    id="payments-easypaisa-account-num"
                    label={t("admin.settings.payments.easypaisaAccountNum")}
                    type="text"
                    isSet={dto.easypaisa.accountNumSet}
                    masked={dto.easypaisa.accountNumMasked}
                    fieldState={field.state.value}
                    errors={errors.errorsFor("easypaisaAccountNum", field.state.meta.errors)}
                    onChange={field.handleChange}
                  />
                )}
              </form.Field>

              <form.Field name="easypaisaUsername">
                {(field) => (
                  <SecretInputField
                    id="payments-easypaisa-username"
                    label={t("admin.settings.payments.easypaisaUsername")}
                    type="text"
                    isSet={dto.easypaisa.usernameSet}
                    fieldState={field.state.value}
                    errors={errors.errorsFor("easypaisaUsername", field.state.meta.errors)}
                    onChange={field.handleChange}
                  />
                )}
              </form.Field>

              <form.Field name="easypaisaPassword">
                {(field) => (
                  <SecretInputField
                    id="payments-easypaisa-password"
                    label={t("admin.settings.payments.easypaisaPassword")}
                    type="password"
                    isSet={dto.easypaisa.passwordSet}
                    fieldState={field.state.value}
                    errors={errors.errorsFor("easypaisaPassword", field.state.meta.errors)}
                    onChange={field.handleChange}
                  />
                )}
              </form.Field>
          </div>
          <p className="text-xs text-muted-foreground">{t("admin.settings.payments.easypaisaApiHint")}</p>
          <EncryptedNote>
            <form.Field name="easypaisaSandbox">
              {(field) => (
                <SandboxToggle id="payments-easypaisa-sandbox" checked={field.state.value} onChange={field.handleChange} />
              )}
            </form.Field>
          </EncryptedNote>
        </CardContent>
      </Card>

      {summaries}

      <form.Subscribe selector={(s) => ({ dirty: !s.isDefaultValue, submitting: s.isSubmitting, formErrors: s.errors })}>
        {({ dirty, submitting, formErrors }) => {
          const clientFormError =
            formErrors.length > 0
              ? typeof formErrors[0] === "string"
                ? formErrors[0]
                : String(formErrors[0])
              : null;
          return (
            <SaveBar
              formError={errors.formError ?? clientFormError}
              dirty={dirty}
              idleText={dirty ? PAYMENT_COPY.unsaved : t("content.ui.unsavedHint")}
              submit={
                <Button type="submit" disabled={submitting} className="bg-foreground text-background hover:bg-foreground/85">
                  {submitting ? <Spinner /> : null}
                  {submitting ? t("content.ui.saving") : t("admin.settings.payments.save")}
                </Button>
              }
            />
          );
        }}
      </form.Subscribe>
    </form>
  );
}

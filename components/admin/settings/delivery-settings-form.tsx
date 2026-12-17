"use client";

import { useForm } from "@tanstack/react-form";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { parseRupees, rupeesText } from "@/client/admin-api";
import { adminContentApi } from "@/client/admin-content";
import { SaveBar } from "@/components/admin/content/save-bar";
import { SwitchField } from "@/components/admin/fields";
import { FormField } from "@/components/admin/form-field";
import { useFormErrors } from "@/components/admin/catalog/use-form-errors";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FieldGroup } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { t } from "@/i18n";
import { deliverySettingsPatchSchema, type DeliverySettings } from "@/shared/content";

type Values = {
  chargeEnabled: boolean;
  standardDeliveryFee: string;
  freeAboveEnabled: boolean;
  freeAboveAmount: string;
  codEnabled: boolean;
  codMaxOrderValue: string;
  openParcelEnabled: boolean;
  openParcelText: string;
  returnWindowDays: string;
};

// Client checks: rupee text → paisa, then the contract schema. Errors land on each field.
function validate({ value }: { value: Values }) {
  const fields: Record<string, string> = {};
  const std = parseRupees(value.standardDeliveryFee);
  const free = parseRupees(value.freeAboveAmount);
  const max = parseRupees(value.codMaxOrderValue);
  if (Number.isNaN(std)) fields.standardDeliveryFee = t("settings.ui.delivery.standardFeeInvalid");
  if (Number.isNaN(free) || free === 0) fields.freeAboveAmount = t("settings.ui.delivery.amountInvalid");
  else if (value.freeAboveEnabled && free === null) fields.freeAboveAmount = t("settings.ui.delivery.freeAboveRequired");
  if (Number.isNaN(max) || max === 0) fields.codMaxOrderValue = t("settings.ui.delivery.amountInvalid");
  if (Object.keys(fields).length === 0) {
    const parsed = deliverySettingsPatchSchema.safeParse(toPatch(value));
    if (!parsed.success) for (const issue of parsed.error.issues) fields[String(issue.path[0] ?? "_")] ??= issue.message;
  }
  return Object.keys(fields).length ? { fields } : undefined;
}

function toPatch(v: Values) {
  return {
    chargeEnabled: v.chargeEnabled,
    standardDeliveryFee: parseRupees(v.standardDeliveryFee),
    freeAboveEnabled: v.freeAboveEnabled,
    freeAboveAmount: parseRupees(v.freeAboveAmount),
    codEnabled: v.codEnabled,
    codMaxOrderValue: parseRupees(v.codMaxOrderValue),
    openParcelEnabled: v.openParcelEnabled,
    openParcelText: v.openParcelText,
    returnWindowDays: v.returnWindowDays.trim() === "" ? Number.NaN : Number(v.returnWindowDays),
  };
}

// FR-A6.3: delivery charge on/off, free-delivery threshold, COD rules and the open-parcel line.
export function DeliverySettingsForm({
  settings,
  zonesCard,
}: {
  settings: DeliverySettings;
  zonesCard?: ReactNode;
}) {
  const router = useRouter();
  const errors = useFormErrors();
  const form = useForm({
    defaultValues: {
      chargeEnabled: settings.chargeEnabled,
      standardDeliveryFee: rupeesText(settings.standardDeliveryFee),
      freeAboveEnabled: settings.freeAboveEnabled,
      freeAboveAmount: rupeesText(settings.freeAboveAmount),
      codEnabled: settings.codEnabled,
      codMaxOrderValue: rupeesText(settings.codMaxOrderValue),
      openParcelEnabled: settings.openParcelEnabled,
      openParcelText: settings.openParcelText,
      returnWindowDays: String(settings.returnWindowDays),
    } satisfies Values as Values,
    validators: { onSubmit: validate },
    onSubmit: async ({ value }) => {
      errors.reset();
      try {
        await adminContentApi.updateDeliverySettings(toPatch(value));
        toast.success(t("settings.ui.saved"));
        router.refresh();
      } catch (e) {
        errors.fromError(e);
      }
    },
  });

  const rupees = (name: "standardDeliveryFee" | "freeAboveAmount" | "codMaxOrderValue", id: string, label: string, hint: string, disabled: boolean) => (
    <form.Field name={name}>
      {(field) => {
        const errs = errors.errorsFor(name, field.state.meta.errors);
        return (
          <FormField id={id} label={label} hint={hint} errors={errs}>
            <InputGroup data-disabled={disabled || undefined}>
              <InputGroupAddon>
                <InputGroupText>Rs.</InputGroupText>
              </InputGroupAddon>
              <InputGroupInput
                id={id}
                inputMode="decimal"
                autoComplete="off"
                placeholder="0"
                disabled={disabled}
                aria-invalid={errs.length > 0 || undefined}
                aria-describedby={errs.length ? `${id}-error` : `${id}-hint`}
                value={field.state.value}
                onBlur={field.handleBlur}
                onChange={(e) => field.handleChange(e.target.value)}
              />
            </InputGroup>
          </FormField>
        );
      }}
    </form.Field>
  );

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
        <CardHeader>
          <CardTitle>
            <h2>{t("settings.ui.delivery.chargeCard")}</h2>
          </CardTitle>
          <CardDescription>{t("settings.ui.delivery.chargeHint")}</CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <form.Field name="chargeEnabled">
              {(field) => {
                const errs = errors.errorsFor("chargeEnabled", field.state.meta.errors);
                return (
                  <div className="flex flex-col gap-1.5">
                    <SwitchField
                      id="delivery-charge"
                      label={t("settings.ui.delivery.charge")}
                      hint={t("settings.ui.delivery.chargeFieldHint")}
                      checked={field.state.value}
                      onCheckedChange={field.handleChange}
                    />
                    {errs.length > 0 ? (
                      <p role="alert" className="text-xs font-medium text-destructive">
                        {typeof errs[0] === "string" ? errs[0] : errs[0]?.message}
                      </p>
                    ) : null}
                  </div>
                );
              }}
            </form.Field>
            <form.Subscribe selector={(s) => [s.values.chargeEnabled, s.values.freeAboveEnabled] as const}>
              {([chargeEnabled, freeAboveEnabled]) => (
                <>
                  {rupees("standardDeliveryFee", "delivery-standard-fee", t("settings.ui.delivery.standardFee"), t("settings.ui.delivery.standardFeeHint"), !chargeEnabled)}
                  <form.Field name="freeAboveEnabled">
                    {(field) => (
                      <SwitchField
                        id="delivery-free-above"
                        label={t("settings.ui.delivery.freeAbove")}
                        hint={t("settings.ui.delivery.freeAboveHint")}
                        checked={field.state.value}
                        disabled={!chargeEnabled}
                        onCheckedChange={field.handleChange}
                      />
                    )}
                  </form.Field>
                  {rupees("freeAboveAmount", "delivery-free-amount", t("settings.ui.delivery.freeAboveAmount"), t("settings.ui.delivery.freeAboveAmountHint"), !chargeEnabled || !freeAboveEnabled)}
                </>
              )}
            </form.Subscribe>
          </FieldGroup>
        </CardContent>
      </Card>

      {zonesCard}

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>{t("settings.ui.delivery.codCard")}</h2>
          </CardTitle>
          <CardDescription>{t("settings.ui.delivery.codHint")}</CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <form.Field name="codEnabled">
              {(field) => (
                <SwitchField id="delivery-cod" label={t("settings.ui.delivery.cod")} hint={t("settings.ui.delivery.codFieldHint")} checked={field.state.value} onCheckedChange={field.handleChange} />
              )}
            </form.Field>
            <form.Subscribe selector={(s) => s.values.codEnabled}>
              {(codEnabled) => rupees("codMaxOrderValue", "delivery-cod-max", t("settings.ui.delivery.codMax"), t("settings.ui.delivery.codMaxHint"), !codEnabled)}
            </form.Subscribe>
            <form.Field name="openParcelEnabled">
              {(field) => (
                <SwitchField
                  id="delivery-open-parcel-enabled"
                  label={t("settings.ui.delivery.openParcelEnabled")}
                  hint={t("settings.ui.delivery.openParcelEnabledHint")}
                  checked={field.state.value}
                  onCheckedChange={field.handleChange}
                />
              )}
            </form.Field>
            <form.Subscribe selector={(s) => s.values.openParcelEnabled}>
              {(openParcelEnabled) => (
                <form.Field name="openParcelText">
                  {(field) => (
                    <FormField id="delivery-open-parcel" label={t("settings.ui.delivery.openParcel")} hint={t("settings.ui.delivery.openParcelHint")} errors={errors.errorsFor("openParcelText", field.state.meta.errors)}>
                      <Textarea id="delivery-open-parcel" rows={2} maxLength={300} disabled={!openParcelEnabled} value={field.state.value} onBlur={field.handleBlur} onChange={(e) => field.handleChange(e.target.value)} />
                    </FormField>
                  )}
                </form.Field>
              )}
            </form.Subscribe>
            <form.Field name="returnWindowDays">
              {(field) => (
                <FormField id="delivery-return-window" label={t("settings.ui.delivery.returnWindow")} hint={t("settings.ui.delivery.returnWindowHint")} errors={errors.errorsFor("returnWindowDays", field.state.meta.errors)}>
                  <Input id="delivery-return-window" type="number" inputMode="numeric" min={0} max={90} className="max-w-32" value={field.state.value} onBlur={field.handleBlur} onChange={(e) => field.handleChange(e.target.value)} />
                </FormField>
              )}
            </form.Field>
          </FieldGroup>
        </CardContent>
      </Card>

      <SaveBar
        formError={errors.formError}
        idleText={t("content.ui.unsavedHint")}
        submit={
          <form.Subscribe selector={(s) => s.isSubmitting}>
            {(isSubmitting) => (
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? <Spinner /> : null}
                {isSubmitting ? t("content.ui.saving") : t("settings.ui.save")}
              </Button>
            )}
          </form.Subscribe>
        }
      />
    </form>
  );
}

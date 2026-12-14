"use client";

import { useForm } from "@tanstack/react-form";
import Trash2 from "lucide-react/icons/trash-2";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { adminFetch } from "@/client/admin-api";
import { useFormErrors } from "@/components/admin/catalog/use-form-errors";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { SaveBar } from "@/components/admin/content/save-bar";
import { OptionSelect, SwitchField } from "@/components/admin/fields";
import { FormField } from "@/components/admin/form-field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FieldGroup } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { Spinner } from "@/components/ui/spinner";
import { t } from "@/i18n";
import type { AdminCouponDetail, CouponAppliesTo, CouponType } from "@/shared/coupons";
import {
  COUPON_COPY,
  initialCouponFormValues,
  mapCouponApiError,
  toCouponPayload,
  validateCouponForm,
} from "./coupon-helpers";
import { CouponTargetPicker, type TargetOption } from "./coupon-target-picker";

export { validateCouponForm };

export function DeleteCouponButton({
  id,
  code,
  usedCount,
  listHref = "/admin/coupons",
}: {
  id: number;
  code: string;
  usedCount: number;
  listHref?: string;
}) {
  const router = useRouter();
  return (
    <ConfirmDialog
      trigger={
        <Button type="button" variant="destructive">
          <Trash2 aria-hidden />
          {t("admin.coupons.delete")}
        </Button>
      }
      title={t("admin.coupons.deleteTitle")}
      description={
        <span>
          {t("admin.coupons.deleteBody", { code })}
          {usedCount > 0 ? (
            <span className="mt-2 block text-xs text-muted-foreground">
              {COUPON_COPY.redeemedNote.replace("{count}", String(usedCount))}
            </span>
          ) : null}
        </span>
      }
      confirmLabel={t("admin.coupons.delete")}
      pendingLabel={COUPON_COPY.deleting}
      danger
      onConfirm={async () => {
        await adminFetch(`/coupons/${id}`, { method: "DELETE" });
        toast.success(t("admin.coupons.deleted"));
        router.push(listHref);
        router.refresh();
      }}
    />
  );
}

export function CouponForm({
  coupon,
  categories,
  products,
  listHref = "/admin/coupons",
}: {
  coupon?: AdminCouponDetail;
  categories: TargetOption[];
  products: TargetOption[];
  /** Where Save, Cancel and Delete return to. */
  listHref?: string;
}) {
  const router = useRouter();
  const errors = useFormErrors();
  const isEdit = Boolean(coupon);

  const form = useForm({
    defaultValues: initialCouponFormValues(coupon),
    validators: { onSubmit: validateCouponForm },
    onSubmit: async ({ value }) => {
      errors.reset();
      const payload = toCouponPayload(value);
      try {
        if (coupon) {
          await adminFetch<AdminCouponDetail>(`/coupons/${coupon.id}`, {
            method: "PATCH",
            json: payload,
          });
          toast.success(t("admin.coupons.saved"));
          router.refresh();
        } else {
          await adminFetch<AdminCouponDetail>("/coupons", {
            method: "POST",
            json: payload,
          });
          toast.success(t("admin.coupons.created"));
          router.push(listHref);
          router.refresh();
        }
      } catch (err) {
        errors.fromError(mapCouponApiError(err));
      }
    },
  });

  const typeOptions = [
    { value: "percent", label: t("admin.coupons.type.percent") },
    { value: "fixed", label: t("admin.coupons.type.fixed") },
  ];

  const appliesToOptions = [
    { value: "all", label: COUPON_COPY.appliesToAll },
    { value: "products", label: COUPON_COPY.appliesToProducts },
    { value: "categories", label: COUPON_COPY.appliesToCategories },
  ];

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
            <h2>{COUPON_COPY.generalCard}</h2>
          </CardTitle>
          <CardDescription>{COUPON_COPY.generalHint}</CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-2">
              <form.Field name="code">
                {(field) => {
                  const errs = errors.errorsFor("code", field.state.meta.errors);
                  return (
                    <FormField
                      id="coupon-code"
                      label={t("admin.coupons.field.code")}
                      hint={t("admin.coupons.field.codeHint")}
                      errors={errs}
                    >
                      <Input
                        id="coupon-code"
                        value={field.state.value}
                        maxLength={40}
                        autoComplete="off"
                        placeholder="WINTER15"
                        className="font-mono uppercase"
                        aria-invalid={errs.length > 0 || undefined}
                        onBlur={field.handleBlur}
                        onChange={(e) => field.handleChange(e.target.value.toUpperCase())}
                      />
                    </FormField>
                  );
                }}
              </form.Field>

              <form.Field name="type">
                {(field) => (
                  <OptionSelect
                    id="coupon-type"
                    label={t("admin.coupons.field.type")}
                    options={typeOptions}
                    value={field.state.value}
                    onValueChange={(next) => {
                      const nextType = next as CouponType;
                      field.handleChange(nextType);
                      form.setFieldValue("valueText", "");
                      if (nextType === "fixed") form.setFieldValue("maxDiscountText", "");
                    }}
                  />
                )}
              </form.Field>
            </div>

            <form.Subscribe selector={(s) => s.values.type}>
              {(type) => (
                <div className="grid gap-4 sm:grid-cols-2">
                  <form.Field name="valueText">
                    {(field) => {
                      const errs = errors.errorsFor("valueText", field.state.meta.errors);
                      return (
                        <FormField
                          id="coupon-value"
                          label={
                            type === "percent"
                              ? t("admin.coupons.field.valuePercent")
                              : t("admin.coupons.field.valueFixed")
                          }
                          errors={errs}
                        >
                          <InputGroup>
                            {type === "fixed" ? (
                              <InputGroupAddon>
                                <InputGroupText>Rs.</InputGroupText>
                              </InputGroupAddon>
                            ) : null}
                            <InputGroupInput
                              id="coupon-value"
                              inputMode="decimal"
                              autoComplete="off"
                              placeholder={type === "percent" ? "15" : "500"}
                              aria-invalid={errs.length > 0 || undefined}
                              value={field.state.value}
                              onBlur={field.handleBlur}
                              onChange={(e) => field.handleChange(e.target.value)}
                            />
                            {type === "percent" ? (
                              <InputGroupAddon align="inline-end">
                                <InputGroupText>%</InputGroupText>
                              </InputGroupAddon>
                            ) : null}
                          </InputGroup>
                        </FormField>
                      );
                    }}
                  </form.Field>

                  <form.Field name="maxDiscountText">
                    {(field) => {
                      const errs = errors.errorsFor("maxDiscountText", field.state.meta.errors);
                      const disabled = type !== "percent";
                      return (
                        <FormField
                          id="coupon-max-discount"
                          label={t("admin.coupons.field.maxDiscount")}
                          hint={COUPON_COPY.maxDiscountHint}
                          errors={errs}
                        >
                          <InputGroup data-disabled={disabled || undefined}>
                            <InputGroupAddon>
                              <InputGroupText>Rs.</InputGroupText>
                            </InputGroupAddon>
                            <InputGroupInput
                              id="coupon-max-discount"
                              inputMode="decimal"
                              autoComplete="off"
                              placeholder="1500"
                              disabled={disabled}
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
                </div>
              )}
            </form.Subscribe>

            <form.Field name="applyPerItem">
              {(field) => (
                <SwitchField
                  id="coupon-apply-per-item"
                  label={t("admin.coupons.field.applyPerItem")}
                  hint={t("admin.coupons.field.applyPerItemHint")}
                  checked={field.state.value}
                  onCheckedChange={field.handleChange}
                />
              )}
            </form.Field>

            <form.Field name="isActive">
              {(field) => (
                <SwitchField
                  id="coupon-is-active"
                  label={t("admin.coupons.field.isActive")}
                  hint={COUPON_COPY.isActiveHint}
                  checked={field.state.value}
                  onCheckedChange={field.handleChange}
                />
              )}
            </form.Field>
          </FieldGroup>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>{COUPON_COPY.limitsCard}</h2>
          </CardTitle>
          <CardDescription>{COUPON_COPY.limitsHint}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 sm:grid-cols-3">
            <form.Field name="minSubtotalText">
              {(field) => {
                const errs = errors.errorsFor("minSubtotalText", field.state.meta.errors);
                return (
                  <FormField
                    id="coupon-min-subtotal"
                    label={t("admin.coupons.field.minSubtotal")}
                    hint={COUPON_COPY.minSubtotalHint}
                    errors={errs}
                  >
                    <InputGroup>
                      <InputGroupAddon>
                        <InputGroupText>Rs.</InputGroupText>
                      </InputGroupAddon>
                      <InputGroupInput
                        id="coupon-min-subtotal"
                        inputMode="decimal"
                        autoComplete="off"
                        placeholder="0"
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

            <form.Field name="usageLimitText">
              {(field) => {
                const errs = errors.errorsFor("usageLimitText", field.state.meta.errors);
                return (
                  <FormField
                    id="coupon-usage-limit"
                    label={t("admin.coupons.field.usageLimit")}
                    errors={errs}
                  >
                    <Input
                      id="coupon-usage-limit"
                      inputMode="numeric"
                      autoComplete="off"
                      placeholder="200"
                      aria-invalid={errs.length > 0 || undefined}
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(e) => field.handleChange(e.target.value)}
                    />
                  </FormField>
                );
              }}
            </form.Field>

            <form.Field name="perCustomerLimitText">
              {(field) => {
                const errs = errors.errorsFor("perCustomerLimitText", field.state.meta.errors);
                return (
                  <FormField
                    id="coupon-per-customer-limit"
                    label={t("admin.coupons.field.perCustomerLimit")}
                    errors={errs}
                  >
                    <Input
                      id="coupon-per-customer-limit"
                      inputMode="numeric"
                      autoComplete="off"
                      placeholder="1"
                      aria-invalid={errs.length > 0 || undefined}
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(e) => field.handleChange(e.target.value)}
                    />
                  </FormField>
                );
              }}
            </form.Field>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>{COUPON_COPY.scheduleCard}</h2>
          </CardTitle>
          <CardDescription>{COUPON_COPY.scheduleHint}</CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-2">
              <form.Field name="startsAtDate">
                {(field) => {
                  const errs = errors.errorsFor("startsAtDate", field.state.meta.errors);
                  return (
                    <FormField
                      id="coupon-starts-at"
                      label={t("admin.coupons.field.startsAt")}
                      hint={COUPON_COPY.startsAtHint}
                      errors={errs}
                    >
                      <Input
                        id="coupon-starts-at"
                        type="date"
                        value={field.state.value}
                        aria-invalid={errs.length > 0 || undefined}
                        onChange={(e) => field.handleChange(e.target.value)}
                      />
                    </FormField>
                  );
                }}
              </form.Field>

              <form.Field name="endsAtDate">
                {(field) => {
                  const errs = errors.errorsFor("endsAtDate", field.state.meta.errors);
                  return (
                    <FormField
                      id="coupon-ends-at"
                      label={t("admin.coupons.field.endsAt")}
                      hint={COUPON_COPY.endsAtHint}
                      errors={errs}
                    >
                      <Input
                        id="coupon-ends-at"
                        type="date"
                        value={field.state.value}
                        aria-invalid={errs.length > 0 || undefined}
                        onChange={(e) => field.handleChange(e.target.value)}
                      />
                    </FormField>
                  );
                }}
              </form.Field>
            </div>

            <form.Field name="appliesTo">
              {(field) => (
                <OptionSelect
                  id="coupon-applies-to"
                  label={COUPON_COPY.appliesToLabel}
                  options={appliesToOptions}
                  value={field.state.value}
                  onValueChange={(next) => field.handleChange(next as CouponAppliesTo)}
                />
              )}
            </form.Field>

            <form.Subscribe selector={(s) => s.values.appliesTo}>
              {(appliesTo) => {
                if (appliesTo === "products") {
                  return (
                    <form.Field name="productIds">
                      {(field) => (
                        <CouponTargetPicker
                          id="coupon-products-picker"
                          mode="products"
                          label={COUPON_COPY.pickProductsLabel}
                          initialOptions={products}
                          value={field.state.value}
                          onChange={field.handleChange}
                          errors={errors.errorsFor("productIds", field.state.meta.errors)}
                        />
                      )}
                    </form.Field>
                  );
                }
                if (appliesTo === "categories") {
                  return (
                    <form.Field name="categoryIds">
                      {(field) => (
                        <CouponTargetPicker
                          id="coupon-categories-picker"
                          mode="categories"
                          label={COUPON_COPY.pickCategoriesLabel}
                          initialOptions={categories}
                          value={field.state.value}
                          onChange={field.handleChange}
                          errors={errors.errorsFor("categoryIds", field.state.meta.errors)}
                        />
                      )}
                    </form.Field>
                  );
                }
                return null;
              }}
            </form.Subscribe>
          </FieldGroup>
        </CardContent>
      </Card>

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
              idleText={t("content.ui.unsavedHint")}
              cancelHref={listHref}
              submit={
                <Button type="submit" disabled={submitting}>
                  {submitting ? <Spinner /> : null}
                  {submitting
                    ? t("content.ui.saving")
                    : isEdit
                      ? t("admin.coupons.save")
                      : t("admin.coupons.create")}
                </Button>
              }
            />
          );
        }}
      </form.Subscribe>
    </form>
  );
}

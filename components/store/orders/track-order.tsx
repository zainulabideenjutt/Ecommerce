"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import PackageSearch from "lucide-react/icons/package-search";
import TriangleAlert from "lucide-react/icons/triangle-alert";
import { ordersApi, StoreApiError } from "@/client/orders-api";
import { saveRecentOrder } from "@/client/orders-storage";
import { syncPushForOrder } from "@/client/push";
import { MyOrdersLink } from "@/components/store/my-orders-link";
import { StorePageShell } from "@/components/store/orders/order-parts";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { t } from "@/i18n";
import { orderLookupRequestSchema } from "@/shared/orders";

// FR-8.4: find a guest order by order number + phone. The server answers with one generic
// "not found" message (no hints) and returns an access token, which this device then keeps.

export function TrackOrder({ defaultNumber = "" }: { defaultNumber?: string }) {
  const router = useRouter();
  const [orderNumber, setOrderNumber] = React.useState(defaultNumber);
  const [phone, setPhone] = React.useState("");
  const [errors, setErrors] = React.useState<{ orderNumber?: string; phone?: string }>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setFormError(null);
    const input = { orderNumber: orderNumber.replace(/^#/, "").trim(), phone };
    const parsed = orderLookupRequestSchema.safeParse(input);
    if (!parsed.success) {
      const next: typeof errors = {};
      for (const issue of parsed.error.issues) {
        if (issue.path[0] === "orderNumber") next.orderNumber ??= t("orders.ui.track.numberRequired");
        if (issue.path[0] === "phone") next.phone ??= t("checkout.error.phone");
      }
      setErrors(next);
      document.getElementById(next.orderNumber ? "track-number" : "track-phone")?.focus();
      return;
    }
    setErrors({});
    setPending(true);
    try {
      const res = await ordersApi.lookup(input);
      saveRecentOrder({ number: res.orderNumber, token: res.token, placedAt: Date.now() });
      void syncPushForOrder(res.orderNumber, res.token);
      router.push(`/orders/${encodeURIComponent(res.orderNumber)}`);
    } catch (error) {
      setFormError(error instanceof StoreApiError ? error.message : t("orders.ui.error.generic"));
      setPending(false);
    }
  }

  return (
    <StorePageShell crumbs={[{ label: t("nav.trackYourOrder") }]}>
      <div className="mx-auto flex w-full max-w-lg flex-col gap-6">
        <div className="flex flex-col gap-1">
          <h1 className="font-heading text-2xl font-semibold tracking-tight sm:text-3xl">{t("orders.ui.track.heading")}</h1>
          <p className="text-sm text-muted-foreground">{t("orders.ui.track.subtitle")}</p>
        </div>

        <form noValidate onSubmit={onSubmit} className="flex flex-col gap-5 rounded-xl bg-card shadow-card p-5 sm:p-6">
          {formError ? (
            <div
              role="alert"
              data-testid="track-error"
              className="flex items-start gap-3 rounded-lg bg-destructive-soft p-3 text-sm text-destructive-soft-foreground"
            >
              <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
              <p>{formError}</p>
            </div>
          ) : null}
          <FieldGroup>
            <Field data-invalid={Boolean(errors.orderNumber)}>
              <FieldLabel htmlFor="track-number">{t("orders.ui.track.number")}</FieldLabel>
              <Input
                id="track-number"
                name="orderNumber"
                inputMode="numeric"
                autoComplete="off"
                placeholder="10001"
                maxLength={21}
                value={orderNumber}
                aria-invalid={Boolean(errors.orderNumber)}
                onChange={(e) => setOrderNumber(e.target.value)}
              />
              {errors.orderNumber ? <FieldError>{errors.orderNumber}</FieldError> : null}
            </Field>
            <Field data-invalid={Boolean(errors.phone)}>
              <FieldLabel htmlFor="track-phone">{t("checkout.field.phone")}</FieldLabel>
              <Input
                id="track-phone"
                name="phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder={t("checkout.field.phonePlaceholder")}
                maxLength={20}
                value={phone}
                aria-invalid={Boolean(errors.phone)}
                onChange={(e) => setPhone(e.target.value)}
              />
              <FieldDescription>{t("orders.ui.track.phoneHint")}</FieldDescription>
              {errors.phone ? <FieldError>{errors.phone}</FieldError> : null}
            </Field>
          </FieldGroup>
          <Button type="submit" size="lg" disabled={pending} className="min-h-11 w-full">
            {pending ? <Spinner /> : <PackageSearch aria-hidden className="size-4" />}
            {t("orders.ui.track.submit")}
          </Button>
        </form>

        <p className="text-center text-sm text-muted-foreground">
          {t("orders.ui.track.recentPrefix")}{" "}
          <MyOrdersLink className="font-medium text-brand underline-offset-4 hover:underline">
            {t("orders.ui.navMyOrders")}
          </MyOrdersLink>
        </p>
      </div>
    </StorePageShell>
  );
}

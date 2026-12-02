"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Banknote from "lucide-react/icons/banknote";
import Check from "lucide-react/icons/check";
import ChevronsUpDown from "lucide-react/icons/chevrons-up-down";
import PackageCheck from "lucide-react/icons/package-check";
import ShieldCheck from "lucide-react/icons/shield-check";
import ShoppingBag from "lucide-react/icons/shopping-bag";
import TriangleAlert from "lucide-react/icons/triangle-alert";
import { clearCart, reconcileCartWithQuote, useCartItems } from "@/client/cart-store";
import { ordersApi, StoreApiError } from "@/client/orders-api";
import { clearCheckoutAttemptKey, getCheckoutAttemptKey, saveRecentOrder } from "@/client/orders-storage";
import { routes } from "@/components/store/links";
import { ItemThumb, StorePageShell, SummaryRow } from "@/components/store/orders/order-parts";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldSet, FieldLegend } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { t, type MessageKey } from "@/i18n";
import { formatPKR } from "@/shared/money";
import { placeOrderRequestSchema, type CheckoutQuoteResult, type StoreCity } from "@/shared/orders";
import { normalizePkMobile } from "@/shared/phone";
import type { PaymentMethod } from "@/shared/settings";

// FR-6 steps 1–5, FR-6.1, FR-6.2, FR-5.5, NFR-15: the form collects who and where; every price,
// total and COD rule comes from POST /api/checkout/quote and is re-checked by the server on
// POST /api/checkout/orders. The client never submits prices.

type FieldName = "customerName" | "phone" | "email" | "cityId" | "addressLine" | "notes";

interface FormValues {
  customerName: string;
  phone: string;
  email: string;
  cityId: number | null;
  addressLine: string;
  notes: string;
}

const EMPTY_VALUES: FormValues = { customerName: "", phone: "", email: "", cityId: null, addressLine: "", notes: "" };

const fieldIds: Record<FieldName, string> = {
  customerName: "checkout-name",
  phone: "checkout-phone",
  email: "checkout-email",
  cityId: "checkout-city",
  addressLine: "checkout-address",
  notes: "checkout-notes",
};

const fieldErrorKeys: Record<FieldName, MessageKey> = {
  customerName: "checkout.error.name",
  phone: "checkout.error.phone",
  email: "checkout.error.email",
  cityId: "checkout.error.city",
  addressLine: "checkout.error.address",
  notes: "checkout.error.notes",
};

const FIELD_ORDER: FieldName[] = ["customerName", "phone", "email", "cityId", "addressLine", "notes"];

const paymentLabelKeys: Record<PaymentMethod, MessageKey> = {
  cod: "checkout.payment.cod",
  jazzcash: "checkout.payment.jazzcash",
  easypaisa: "checkout.payment.easypaisa",
};

type QuoteState =
  | { status: "loading"; data: CheckoutQuoteResult | null }
  | { status: "ready"; data: CheckoutQuoteResult }
  | { status: "error"; data: CheckoutQuoteResult | null };

type SubmitError = { code: string; message: string } | null;

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = React.useState(value);
  React.useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), ms);
    return () => window.clearTimeout(id);
  }, [value, ms]);
  return debounced;
}

export function CheckoutPage() {
  const router = useRouter();
  const { items, isReady } = useCartItems();
  const [values, setValues] = React.useState<FormValues>(EMPTY_VALUES);
  const [errors, setErrors] = React.useState<Partial<Record<FieldName, string>>>({});
  const [paymentMethod, setPaymentMethod] = React.useState<PaymentMethod>("cod");
  const [cities, setCities] = React.useState<StoreCity[] | null>(null);
  const [citiesError, setCitiesError] = React.useState(false);
  const [quote, setQuote] = React.useState<QuoteState>({ status: "loading", data: null });
  const [quoteRetry, setQuoteRetry] = React.useState(0);
  const [submitting, setSubmitting] = React.useState(false);
  const [submitError, setSubmitError] = React.useState<SubmitError>(null);
  const [placed, setPlaced] = React.useState(false);
  const errorRef = React.useRef<HTMLDivElement>(null);

  // Cities (active, sorted) for the delivery city picker.
  React.useEffect(() => {
    const controller = new AbortController();
    ordersApi
      .cities(controller.signal)
      .then((res) => setCities(res.cities))
      .catch((error: unknown) => {
        if (!controller.signal.aborted && !(error instanceof DOMException)) setCitiesError(true);
      });
    return () => controller.abort();
  }, []);

  const itemsKey = items.map((i) => `${i.variantId}:${i.quantity}`).join(",");
  const normalizedPhone = normalizePkMobile(values.phone);
  const debouncedPhone = useDebounced(normalizedPhone, 400);

  // Server quote: totals, delivery fee for the chosen city and whether COD is allowed (D2).
  React.useEffect(() => {
    if (!isReady || items.length === 0 || placed) return;
    const controller = new AbortController();
    setQuote((prev) => ({ status: "loading", data: prev.data }));
    ordersApi
      .quote(
        {
          items: items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })),
          cityId: values.cityId,
          phone: debouncedPhone,
        },
        controller.signal,
      )
      .then((data) => {
        if (controller.signal.aborted) return;
        setQuote({ status: "ready", data });
        reconcileCartWithQuote(data.quote);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) return;
        setQuote((prev) => ({ status: "error", data: prev.data }));
      });
    return () => controller.abort();
    // itemsKey captures every change to the items that matters for the quote.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isReady, itemsKey, values.cityId, debouncedPhone, quoteRetry, placed]);

  const data = quote.data;
  const options = data?.paymentOptions ?? [];
  const selectedOption = options.find((o) => o.method === paymentMethod) ?? null;

  // Keep the selection on an available method when the options change.
  React.useEffect(() => {
    if (options.length === 0) return;
    if (!options.some((o) => o.method === paymentMethod)) setPaymentMethod(options[0]!.method);
  }, [options, paymentMethod]);

  const set = <K extends keyof FormValues>(key: K, value: FormValues[K]) => {
    setValues((v) => ({ ...v, [key]: value }));
    if (errors[key]) setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const focusField = (name: FieldName) => {
    window.requestAnimationFrame(() => document.getElementById(fieldIds[name])?.focus());
  };

  const showSubmitError = (err: SubmitError) => {
    setSubmitError(err);
    if (err) window.requestAnimationFrame(() => errorRef.current?.scrollIntoView({ block: "center", behavior: "smooth" }));
  };

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || !data) return;
    setSubmitError(null);

    const payload = {
      idempotencyKey: getCheckoutAttemptKey(),
      items: items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })),
      customerName: values.customerName,
      phone: values.phone,
      email: values.email.trim() === "" ? null : values.email.trim(),
      cityId: values.cityId ?? 0,
      addressLine: values.addressLine,
      notes: values.notes.trim() === "" ? null : values.notes,
      paymentMethod,
    };

    // Friendly field checks before the round trip; the server validates again.
    const parsed = placeOrderRequestSchema.safeParse(payload);
    if (!parsed.success) {
      const next: Partial<Record<FieldName, string>> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (typeof key === "string" && key in fieldErrorKeys && !next[key as FieldName]) {
          next[key as FieldName] = t(fieldErrorKeys[key as FieldName]);
        }
      }
      setErrors(next);
      const first = FIELD_ORDER.find((f) => next[f]);
      if (first) {
        focusField(first);
        return;
      }
    }
    if (!selectedOption?.available) {
      showSubmitError({
        code: "PAYMENT_METHOD_UNAVAILABLE",
        message: selectedOption?.reason ?? t("checkout.error.paymentUnavailable"),
      });
      return;
    }

    setSubmitting(true);
    try {
      const result = await ordersApi.place(payload);
      saveRecentOrder({ number: result.orderNumber, token: result.token, placedAt: Date.now() });
      clearCheckoutAttemptKey();
      setPlaced(true);
      if (result.redirectUrl) {
        window.location.assign(result.redirectUrl);
        return;
      }
      clearCart();
      router.replace(`/order-received/${encodeURIComponent(result.orderNumber)}`);
    } catch (error) {
      const err =
        error instanceof StoreApiError ? error : new StoreApiError(0, "UNKNOWN", t("orders.ui.error.generic"));
      if (err.code === "VALIDATION_ERROR" && Object.keys(err.fields).length > 0) {
        const next: Partial<Record<FieldName, string>> = {};
        for (const [key, message] of Object.entries(err.fields)) {
          if (key in fieldIds) next[key as FieldName] = message;
        }
        setErrors(next);
        const first = FIELD_ORDER.find((f) => next[f]);
        if (first) focusField(first);
        else showSubmitError({ code: err.code, message: err.message });
      } else if (err.code === "CITY_INVALID") {
        setErrors((e) => ({ ...e, cityId: err.message }));
        focusField("cityId");
      } else {
        showSubmitError({ code: err.code, message: err.message });
        // Stock or COD rules changed under us: refresh the server quote so the summary is current.
        if (["STOCK_CHANGED", "ITEM_UNAVAILABLE", "PAYMENT_METHOD_UNAVAILABLE"].includes(err.code)) {
          setQuoteRetry((n) => n + 1);
        }
      }
    } finally {
      setSubmitting(false);
    }
  }

  const crumbs = [{ label: t("cart.title"), href: routes.cart }, { label: t("checkout.title") }];
  const isEmpty = isReady && items.length === 0 && !placed;

  return (
    <StorePageShell crumbs={crumbs}>
      <h1 className="font-heading text-2xl font-semibold tracking-tight sm:text-3xl">{t("checkout.heading")}</h1>

      {!isReady || (!data && quote.status === "loading" && !isEmpty) ? (
        <CheckoutSkeleton />
      ) : placed ? (
        <div role="status" className="flex items-center gap-3 rounded-xl border bg-card p-5 text-sm">
          <Spinner />
          {t("checkout.redirecting")}
        </div>
      ) : isEmpty ? (
        <EmptyCheckout />
      ) : !data ? (
        <QuoteFailed onRetry={() => setQuoteRetry((n) => n + 1)} />
      ) : (
        <form
          id="checkout-form"
          noValidate
          onSubmit={onSubmit}
          data-testid="checkout-form"
          className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_24rem] lg:gap-8"
        >
          <div className="flex min-w-0 flex-col gap-6">
            {submitError ? (
              <div
                ref={errorRef}
                role="alert"
                data-testid="checkout-error"
                data-code={submitError.code}
                className="flex items-start gap-3 rounded-xl border border-destructive/40 bg-destructive-soft p-4 text-destructive-soft-foreground"
              >
                <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0" />
                <div className="flex min-w-0 flex-col gap-1 text-sm">
                  <p className="font-medium">{submitError.message}</p>
                  {submitError.code === "STOCK_CHANGED" || submitError.code === "ITEM_UNAVAILABLE" ? (
                    <Link href={routes.cart} className="w-fit font-medium underline underline-offset-4">
                      {t("checkout.error.reviewBag")}
                    </Link>
                  ) : null}
                </div>
              </div>
            ) : null}

            {data.quote.warnings.length > 0 ? (
              <div
                role="status"
                className="flex items-start gap-3 rounded-xl border border-warning/40 bg-warning-soft p-4 text-warning-soft-foreground"
              >
                <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0" />
                <ul className="flex flex-col gap-0.5 text-sm">
                  {data.quote.warnings.map((w) => (
                    <li key={`${w.code}:${w.variantId}`}>{w.message}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            <section className="flex flex-col gap-4 rounded-xl border bg-card p-4 sm:p-5">
              <FieldSet>
                <FieldLegend className="font-heading text-lg font-semibold">{t("checkout.contact.heading")}</FieldLegend>
                <FieldGroup>
                  <Field data-invalid={Boolean(errors.customerName)}>
                    <FieldLabel htmlFor={fieldIds.customerName}>{t("checkout.field.name")}</FieldLabel>
                    <Input
                      id={fieldIds.customerName}
                      name="customerName"
                      autoComplete="name"
                      value={values.customerName}
                      maxLength={80}
                      aria-invalid={Boolean(errors.customerName)}
                      onChange={(e) => set("customerName", e.target.value)}
                    />
                    {errors.customerName ? <FieldError>{errors.customerName}</FieldError> : null}
                  </Field>
                  <Field data-invalid={Boolean(errors.phone)}>
                    <FieldLabel htmlFor={fieldIds.phone}>{t("checkout.field.phone")}</FieldLabel>
                    <Input
                      id={fieldIds.phone}
                      name="phone"
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      placeholder={t("checkout.field.phonePlaceholder")}
                      value={values.phone}
                      maxLength={20}
                      aria-invalid={Boolean(errors.phone)}
                      aria-describedby="checkout-phone-hint"
                      onChange={(e) => set("phone", e.target.value)}
                    />
                    <FieldDescription id="checkout-phone-hint">{t("checkout.field.phoneHint")}</FieldDescription>
                    {errors.phone ? <FieldError>{errors.phone}</FieldError> : null}
                  </Field>
                  <Field data-invalid={Boolean(errors.email)}>
                    <FieldLabel htmlFor={fieldIds.email}>{t("checkout.field.email")}</FieldLabel>
                    <Input
                      id={fieldIds.email}
                      name="email"
                      type="email"
                      inputMode="email"
                      autoComplete="email"
                      value={values.email}
                      maxLength={120}
                      aria-invalid={Boolean(errors.email)}
                      onChange={(e) => set("email", e.target.value)}
                    />
                    <FieldDescription>{t("checkout.field.emailHint")}</FieldDescription>
                    {errors.email ? <FieldError>{errors.email}</FieldError> : null}
                  </Field>
                </FieldGroup>
              </FieldSet>
            </section>

            <section className="flex flex-col gap-4 rounded-xl border bg-card p-4 sm:p-5">
              <FieldSet>
                <FieldLegend className="font-heading text-lg font-semibold">{t("checkout.delivery.heading")}</FieldLegend>
                <FieldGroup>
                  <Field data-invalid={Boolean(errors.cityId)}>
                    <FieldLabel htmlFor={fieldIds.cityId}>{t("checkout.field.city")}</FieldLabel>
                    <CityPicker
                      cities={cities}
                      failed={citiesError}
                      value={values.cityId}
                      invalid={Boolean(errors.cityId)}
                      onChange={(id) => set("cityId", id)}
                    />
                    {errors.cityId ? <FieldError>{errors.cityId}</FieldError> : null}
                  </Field>
                  <Field data-invalid={Boolean(errors.addressLine)}>
                    <FieldLabel htmlFor={fieldIds.addressLine}>{t("checkout.field.address")}</FieldLabel>
                    <Textarea
                      id={fieldIds.addressLine}
                      name="addressLine"
                      autoComplete="street-address"
                      rows={3}
                      maxLength={300}
                      placeholder={t("checkout.field.addressPlaceholder")}
                      value={values.addressLine}
                      aria-invalid={Boolean(errors.addressLine)}
                      onChange={(e) => set("addressLine", e.target.value)}
                    />
                    {errors.addressLine ? <FieldError>{errors.addressLine}</FieldError> : null}
                  </Field>
                  <Field data-invalid={Boolean(errors.notes)}>
                    <FieldLabel htmlFor={fieldIds.notes}>{t("checkout.field.notes")}</FieldLabel>
                    <Textarea
                      id={fieldIds.notes}
                      name="notes"
                      rows={2}
                      maxLength={500}
                      placeholder={t("checkout.field.notesPlaceholder")}
                      value={values.notes}
                      aria-invalid={Boolean(errors.notes)}
                      onChange={(e) => set("notes", e.target.value)}
                    />
                    {errors.notes ? <FieldError>{errors.notes}</FieldError> : null}
                  </Field>
                </FieldGroup>
              </FieldSet>
            </section>

            <section className="flex flex-col gap-4 rounded-xl border bg-card p-4 sm:p-5">
              <FieldSet>
                <FieldLegend className="font-heading text-lg font-semibold">{t("checkout.payment.heading")}</FieldLegend>
                <RadioGroup
                  value={paymentMethod}
                  onValueChange={(v) => setPaymentMethod(v as PaymentMethod)}
                  aria-label={t("checkout.payment.heading")}
                  className="gap-3"
                >
                  {options.map((option) => {
                    const id = `checkout-pay-${option.method}`;
                    return (
                      <label
                        key={option.method}
                        htmlFor={id}
                        data-disabled={!option.available || undefined}
                        className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border p-4 has-data-checked:border-primary has-data-checked:bg-primary/5 data-disabled:cursor-not-allowed"
                      >
                        <RadioGroupItem id={id} value={option.method} disabled={!option.available} className="mt-0.5" />
                        <span className="flex min-w-0 flex-1 flex-col gap-1">
                          <span className="flex items-center gap-2 font-medium">
                            <Banknote aria-hidden className="size-4 text-primary" />
                            {t(paymentLabelKeys[option.method])}
                          </span>
                          {option.available ? (
                            <span className="text-sm text-muted-foreground">{t("checkout.payment.codHint")}</span>
                          ) : (
                            <span className="text-sm text-destructive" data-testid="cod-reason" data-reason={option.reasonCode ?? undefined}>
                              {option.reason ?? t("checkout.error.paymentUnavailable")}
                            </span>
                          )}
                        </span>
                      </label>
                    );
                  })}
                </RadioGroup>
              </FieldSet>
              <p className="flex items-start gap-2 rounded-lg bg-info-soft px-3 py-2 text-sm text-info-soft-foreground">
                <PackageCheck aria-hidden className="mt-0.5 size-4 shrink-0" />
                <span>{data.quote.openParcelText}</span>
              </p>
            </section>
          </div>

          <CheckoutSummary
            data={data}
            refreshing={quote.status === "loading"}
            quoteFailed={quote.status === "error"}
            onRetry={() => setQuoteRetry((n) => n + 1)}
            submitting={submitting}
            canPlace={data.quote.canCheckout && Boolean(selectedOption?.available)}
          />
        </form>
      )}
    </StorePageShell>
  );
}

function CityPicker({
  cities,
  failed,
  value,
  invalid,
  onChange,
}: {
  cities: StoreCity[] | null;
  failed: boolean;
  value: number | null;
  invalid: boolean;
  onChange: (id: number) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const selected = cities?.find((c) => c.id === value) ?? null;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={fieldIds.cityId}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-invalid={invalid}
          disabled={!cities}
          className="w-full justify-between font-normal aria-invalid:border-destructive"
        >
          <span className={selected ? "truncate" : "truncate text-muted-foreground"}>
            {selected
              ? selected.name
              : failed
                ? t("checkout.field.cityFailed")
                : cities
                  ? t("checkout.field.cityPlaceholder")
                  : t("checkout.field.cityLoading")}
          </span>
          <ChevronsUpDown aria-hidden className="size-4 shrink-0 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-(--radix-popover-trigger-width) p-0">
        <Command>
          <CommandInput placeholder={t("checkout.field.citySearch")} />
          <CommandList>
            <CommandEmpty>{t("checkout.field.cityEmpty")}</CommandEmpty>
            <CommandGroup>
              {(cities ?? []).map((city) => (
                <CommandItem
                  key={city.id}
                  value={`${city.name} ${city.province}`}
                  onSelect={() => {
                    onChange(city.id);
                    setOpen(false);
                  }}
                >
                  <Check aria-hidden className={city.id === value ? "size-4" : "size-4 opacity-0"} />
                  <span className="flex-1">{city.name}</span>
                  <span aria-hidden className="text-xs text-muted-foreground">
                    {city.province}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

function CheckoutSummary({
  data,
  refreshing,
  quoteFailed,
  onRetry,
  submitting,
  canPlace,
}: {
  data: CheckoutQuoteResult;
  refreshing: boolean;
  quoteFailed: boolean;
  onRetry: () => void;
  submitting: boolean;
  canPlace: boolean;
}) {
  const { quote } = data;
  const { delivery } = quote;
  return (
    <aside
      aria-label={t("checkout.summary.heading")}
      aria-busy={refreshing}
      className="flex h-fit flex-col gap-4 rounded-xl border bg-card p-4 sm:p-5 lg:sticky lg:top-28"
    >
      <h2 className="font-heading text-lg font-semibold">{t("checkout.summary.heading")}</h2>
      <ul className="flex flex-col gap-3" aria-label={t("checkout.summary.items")}>
        {quote.lines.map((line) => (
          <li key={line.variantId} className="flex gap-3" data-testid="checkout-line">
            <ItemThumb image={line.image} className="w-12" sizes="48px" />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm">
              <span className="line-clamp-2 font-medium">{line.productName}</span>
              {line.variantLabel ? <span className="text-muted-foreground">{line.variantLabel}</span> : null}
              <span className="text-muted-foreground tabular-nums">
                {t("checkout.summary.qtyTimesPrice", { qty: line.quantity, price: formatPKR(line.unitPrice) })}
              </span>
              {line.outOfStock ? <span className="text-destructive">{t("cart.stock.outOfStock")}</span> : null}
            </div>
            <span className="text-sm font-medium tabular-nums">{formatPKR(line.lineTotal)}</span>
          </li>
        ))}
      </ul>
      <Separator />
      <dl className="flex flex-col gap-2.5">
        <SummaryRow label={t("cart.summary.subtotal")} testId="checkout-subtotal">
          {formatPKR(quote.subtotal)}
        </SummaryRow>
        {quote.discountTotal > 0 ? (
          <SummaryRow label={t("cart.summary.discount")}>-{formatPKR(quote.discountTotal)}</SummaryRow>
        ) : null}
        <SummaryRow label={t("cart.summary.delivery")} testId="checkout-delivery">
          {delivery.isFree ? (
            <span className="text-success">{t("cart.summary.deliveryFree")}</span>
          ) : delivery.pendingCity ? (
            <span className="font-normal text-muted-foreground">{t("checkout.summary.chooseCity")}</span>
          ) : (
            formatPKR(delivery.fee)
          )}
        </SummaryRow>
        {!quote.pricesIncludeTax && quote.taxTotal > 0 ? (
          <SummaryRow label={t("cart.summary.gst")}>{formatPKR(quote.taxTotal)}</SummaryRow>
        ) : null}
      </dl>
      <Separator />
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-semibold">{t("cart.summary.total")}</span>
        <span className="text-lg font-semibold tabular-nums" data-testid="checkout-total">
          {formatPKR(quote.grandTotal)}
        </span>
      </div>
      {quote.pricesIncludeTax ? (
        <p className="-mt-2 text-xs text-muted-foreground">
          {quote.taxTotal > 0
            ? t("cart.summary.includesGst", { amount: formatPKR(quote.taxTotal) })
            : t("cart.summary.pricesIncludeGst")}
        </p>
      ) : null}

      {quoteFailed ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-sm text-destructive">
          <span>{t("checkout.error.quote")}</span>
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>
            {t("cart.error.retry")}
          </Button>
        </div>
      ) : null}

      <Button type="submit" size="lg" className="w-full" disabled={!canPlace || submitting || refreshing}>
        {submitting ? <Spinner /> : null}
        {submitting ? t("checkout.placing") : t("checkout.placeOrder")}
      </Button>
      {!quote.canCheckout ? (
        <p className="text-xs text-destructive">{t("checkout.error.cantCheckout")}</p>
      ) : null}

      <p className="flex items-start gap-2 text-xs text-muted-foreground">
        <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
        <span>
          {t("checkout.legal.prefix")}{" "}
          <Link href={routes.page("terms-and-conditions")} className="underline underline-offset-2 hover:text-foreground">
            {t("nav.termsConditions")}
          </Link>
          {", "}
          <Link href={routes.page("privacy-policy")} className="underline underline-offset-2 hover:text-foreground">
            {t("nav.privacyPolicy")}
          </Link>
          {` ${t("checkout.legal.and")} `}
          <Link href={routes.page("return-exchange-policy")} className="underline underline-offset-2 hover:text-foreground">
            {t("checkout.legal.returns")}
          </Link>
          .
        </span>
      </p>
    </aside>
  );
}

function EmptyCheckout() {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-12 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <ShoppingBag aria-hidden className="size-6" />
      </span>
      <h2 className="font-heading text-lg font-semibold">{t("checkout.empty.title")}</h2>
      <p className="max-w-sm text-sm text-muted-foreground">{t("checkout.empty.body")}</p>
      <div className="mt-2 flex flex-wrap justify-center gap-2">
        <Button asChild>
          <Link href="/">{t("cart.empty.cta")}</Link>
        </Button>
        <Button asChild variant="outline">
          <Link href={routes.recentOrders}>{t("orders.ui.navMyOrders")}</Link>
        </Button>
      </div>
    </div>
  );
}

function QuoteFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive-soft p-5 text-destructive-soft-foreground"
    >
      <p className="text-sm font-medium">{t("checkout.error.quote")}</p>
      <Button type="button" variant="outline" onClick={onRetry}>
        {t("cart.error.retry")}
      </Button>
    </div>
  );
}

export function CheckoutSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_24rem] lg:gap-8" aria-hidden>
      <div className="flex flex-col gap-6">
        {[3, 3, 1].map((rows, i) => (
          <div key={i} className="flex flex-col gap-4 rounded-xl border bg-card p-4 sm:p-5">
            <Skeleton className="h-5 w-40" />
            {Array.from({ length: rows }, (_, j) => (
              <div key={j} className="flex flex-col gap-2">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-11 w-full lg:h-9" />
              </div>
            ))}
          </div>
        ))}
      </div>
      <div className="flex h-fit flex-col gap-3 rounded-xl border bg-card p-5">
        <Skeleton className="h-5 w-32" />
        {[0, 1].map((i) => (
          <div key={i} className="flex gap-3">
            <Skeleton className="aspect-[4/5] w-12 rounded-lg" />
            <div className="flex flex-1 flex-col gap-2">
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-3 w-1/3" />
            </div>
          </div>
        ))}
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-6 w-full" />
        <Skeleton className="h-12 w-full lg:h-10" />
      </div>
    </div>
  );
}

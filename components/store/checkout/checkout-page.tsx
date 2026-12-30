"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { trackBeginCheckout } from "@/client/analytics";
import ArrowRight from "lucide-react/icons/arrow-right";
import Check from "lucide-react/icons/check";
import CheckCircle2 from "lucide-react/icons/check-circle-2";
import ChevronDown from "lucide-react/icons/chevron-down";
import ChevronsUpDown from "lucide-react/icons/chevrons-up-down";
import Info from "lucide-react/icons/info";
import MapPin from "lucide-react/icons/map-pin";
import Minus from "lucide-react/icons/minus";
import PackageCheck from "lucide-react/icons/package-check";
import Plus from "lucide-react/icons/plus";
import ShoppingBag from "lucide-react/icons/shopping-bag";
import Tag from "lucide-react/icons/tag";
import Trash2 from "lucide-react/icons/trash-2";
import TriangleAlert from "lucide-react/icons/triangle-alert";
import X from "lucide-react/icons/x";
import { toast } from "sonner";
import { authClient } from "@/client/auth-client";
import {
  clearCart,
  reconcileCartWithQuote,
  removeCartItem,
  setCartItemQuantity,
  useCartItems,
} from "@/client/cart-store";
import { ordersApi, StoreApiError } from "@/client/orders-api";
import { clearCheckoutAttemptKey, getCheckoutAttemptKey, saveRecentOrder } from "@/client/orders-storage";
import { getSavedPushEndpoint, syncPushForOrder } from "@/client/push";
import {
  clearStoredCouponCode,
  getStoredCouponCode,
  setStoredCouponCode,
} from "@/components/store/cart/coupon-storage";
import { routes } from "@/components/store/links";
import { MyOrdersLink } from "@/components/store/my-orders-link";
import { ItemThumb, SummaryRow } from "@/components/store/orders/order-parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { t, type MessageKey } from "@/i18n";
import { cn } from "@/lib/utils";
import type { AddressDTO } from "@/shared/account";
import { getAreasForCity } from "@/shared/city-areas";
import { formatPKR } from "@/shared/money";
import { placeOrderRequestSchema, type CheckoutQuoteResult, type StoreCity } from "@/shared/orders";
import { normalizePkMobile } from "@/shared/phone";
import { visibleEmail } from "@/shared/placeholder-email";
import type { PaymentMethod } from "@/shared/settings";

// FR-6 steps 1–5, FR-6.1, FR-6.2, FR-5.5, NFR-15: the form collects who and where; every price,
// coupon discount, delivery fee, GST breakdown and COD rule comes from POST /api/checkout/quote and is
// re-checked by the server on POST /api/checkout/orders. The client never submits prices.

type FieldName =
  | "customerName"
  | "phone"
  | "alternatePhone"
  | "email"
  | "cityId"
  | "area"
  | "addressLine"
  | "landmark"
  | "notes";

interface FormValues {
  customerName: string;
  phone: string;
  alternatePhone: string;
  email: string;
  cityId: number | null;
  area: string;
  addressLine: string;
  landmark: string;
  notes: string;
}

const EMPTY_VALUES: FormValues = {
  customerName: "",
  phone: "",
  alternatePhone: "",
  email: "",
  cityId: null,
  area: "",
  addressLine: "",
  landmark: "",
  notes: "",
};

const fieldIds: Record<FieldName, string> = {
  customerName: "checkout-name",
  phone: "checkout-phone",
  alternatePhone: "checkout-alternate-phone",
  email: "checkout-email",
  cityId: "checkout-city",
  area: "checkout-area",
  addressLine: "checkout-address",
  landmark: "checkout-landmark",
  notes: "checkout-notes",
};

const fieldErrorKeys: Record<FieldName, MessageKey> = {
  customerName: "checkout.error.name",
  phone: "checkout.error.phone",
  alternatePhone: "checkout.error.alternatePhone",
  email: "checkout.error.email",
  cityId: "checkout.error.city",
  area: "checkout.error.area",
  addressLine: "checkout.error.address",
  landmark: "checkout.error.landmark",
  notes: "checkout.error.notes",
};

const FIELD_ORDER: FieldName[] = [
  "customerName",
  "phone",
  "alternatePhone",
  "email",
  "cityId",
  "area",
  "addressLine",
  "landmark",
  "notes",
];

const paymentLabelKeys: Record<PaymentMethod, MessageKey> = {
  cod: "checkout.payment.cod",
  jazzcash: "checkout.payment.jazzcash",
  easypaisa: "checkout.payment.easypaisa",
};

const paymentHintKeys: Record<PaymentMethod, MessageKey> = {
  cod: "checkout.payment.codHint",
  jazzcash: "checkout.payment.jazzcashHint",
  easypaisa: "checkout.payment.easypaisaHint",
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
  const { data: session, isPending: sessionPending } = authClient.useSession();
  const { items, isReady } = useCartItems();
  const [values, setValues] = React.useState<FormValues>(EMPTY_VALUES);
  const [errors, setErrors] = React.useState<Partial<Record<FieldName, string>>>({});
  const [paymentMethod, setPaymentMethod] = React.useState<PaymentMethod>("cod");
  const [cities, setCities] = React.useState<StoreCity[] | null>(null);
  const [citiesError, setCitiesError] = React.useState(false);
  const [savedAddresses, setSavedAddresses] = React.useState<AddressDTO[] | null>(null);
  const [selectedAddressId, setSelectedAddressId] = React.useState<number | null>(null);
  const [activeCoupon, setActiveCoupon] = React.useState<string | null>(null);
  const [couponInitialized, setCouponInitialized] = React.useState(false);
  const [quote, setQuote] = React.useState<QuoteState>({ status: "loading", data: null });
  const [quoteRetry, setQuoteRetry] = React.useState(0);
  const [submitting, setSubmitting] = React.useState(false);
  const [submitError, setSubmitError] = React.useState<SubmitError>(null);
  const [placed, setPlaced] = React.useState(false);
  const errorRef = React.useRef<HTMLDivElement>(null);
  const userEditedRef = React.useRef(false);

  React.useEffect(() => {
    setActiveCoupon(getStoredCouponCode());
    setCouponInitialized(true);
  }, []);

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

  // Saved addresses for signed-in users (GET /api/me/addresses).
  const userId = session?.user?.id ?? null;
  const sessionUserName = session?.user?.name ?? "";
  const sessionUserEmail = session?.user?.email ?? "";
  const sessionUserPhone =
    session?.user && "phoneNumber" in session.user && typeof session.user.phoneNumber === "string"
      ? session.user.phoneNumber
      : "";

  React.useEffect(() => {
    if (!userId) {
      setSavedAddresses(null);
      setSelectedAddressId(null);
      return;
    }
    const controller = new AbortController();
    fetch("/api/me/addresses", {
      headers: { Accept: "application/json" },
      credentials: "same-origin",
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as { addresses: AddressDTO[] };
      })
      .then((body) => {
        if (controller.signal.aborted || !body) return;
        setSavedAddresses(body.addresses);
        if (!userEditedRef.current) {
          const preferred = body.addresses.find((a) => a.isDefault) ?? body.addresses[0] ?? null;
          if (preferred) {
            setSelectedAddressId(preferred.id);
            setValues((v) => ({
              ...v,
              customerName: preferred.fullName,
              phone: preferred.phone,
              cityId: preferred.cityId,
              addressLine: preferred.addressLine,
              email: v.email || visibleEmail(sessionUserEmail),
            }));
          } else {
            setValues((v) => ({
              ...v,
              customerName: v.customerName || sessionUserName,
              email: v.email || visibleEmail(sessionUserEmail),
              phone: v.phone || sessionUserPhone,
            }));
          }
        }
      })
      .catch(() => {
        // Non-blocking: signed-in users can still type a new address manually.
      });
    return () => controller.abort();
  }, [userId, sessionUserName, sessionUserEmail, sessionUserPhone]);

  const itemsKey = items.map((i) => `${i.variantId}:${i.quantity}`).join(",");
  const normalizedPhone = normalizePkMobile(values.phone);
  const debouncedPhone = useDebounced(normalizedPhone, 400);

  // Server quote: totals, coupon discount, delivery fee for the chosen city and COD eligibility (D2).
  React.useEffect(() => {
    if (!isReady || !couponInitialized || items.length === 0 || placed) return;
    const controller = new AbortController();
    setQuote((prev) => ({ status: "loading", data: prev.data }));
    ordersApi
      .quote(
        {
          items: items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })),
          cityId: values.cityId,
          phone: debouncedPhone,
          couponCode: activeCoupon,
        },
        controller.signal,
      )
      .then((data) => {
        if (controller.signal.aborted) return;
        if (data.quote.appliedCoupon) {
          setStoredCouponCode(data.quote.appliedCoupon.code);
        } else if (activeCoupon && data.quote.couponError) {
          clearStoredCouponCode();
        }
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
  }, [isReady, couponInitialized, itemsKey, values.cityId, debouncedPhone, activeCoupon, quoteRetry, placed]);

  const data = quote.data;
  const options = data?.paymentOptions ?? [];

  // NFR-11: begin_checkout / InitiateCheckout once, with the first quote of this visit.
  const checkoutTrackedRef = React.useRef(false);
  React.useEffect(() => {
    if (checkoutTrackedRef.current || !data || data.quote.lines.length === 0) return;
    checkoutTrackedRef.current = true;
    trackBeginCheckout(
      data.quote.lines.map((l) => ({
        id: l.productId,
        name: l.productName,
        price: l.unitPrice,
        quantity: l.quantity,
        category: l.categoryName,
        variant: l.variantLabel || undefined,
      })),
      data.quote.grandTotal,
    );
  }, [data]);
  const selectedOption = options.find((o) => o.method === paymentMethod) ?? null;

  // Keep the selection on an available method when options change.
  React.useEffect(() => {
    if (options.length === 0) return;
    const current = options.find((o) => o.method === paymentMethod);
    if (!current || !current.available) {
      const firstAvailable = options.find((o) => o.available) ?? options[0]!;
      if (firstAvailable.method !== paymentMethod) {
        setPaymentMethod(firstAvailable.method);
      }
    }
  }, [options, paymentMethod]);

  const set = <K extends keyof FormValues>(key: K, value: FormValues[K]) => {
    userEditedRef.current = true;
    if (
      key === "customerName" ||
      key === "phone" ||
      key === "alternatePhone" ||
      key === "cityId" ||
      key === "area" ||
      key === "addressLine" ||
      key === "landmark"
    ) {
      setSelectedAddressId(null);
    }
    setValues((v) => ({ ...v, [key]: value, ...(key === "cityId" && value !== v.cityId ? { area: "" } : {}) }));
    setErrors((e) => ({
      ...e,
      ...(e[key] ? { [key]: undefined } : {}),
      ...(key === "cityId" ? { area: undefined } : {}),
    }));
  };

  const selectSavedAddress = (addr: AddressDTO) => {
    userEditedRef.current = true;
    setSelectedAddressId(addr.id);
    setValues((v) => ({
      ...v,
      customerName: addr.fullName,
      phone: addr.phone,
      cityId: addr.cityId,
      area: "",
      addressLine: addr.addressLine,
      landmark: "",
      email: v.email || visibleEmail(session?.user?.email),
    }));
    setErrors((e) => ({
      ...e,
      customerName: undefined,
      phone: undefined,
      cityId: undefined,
      area: undefined,
      addressLine: undefined,
      landmark: undefined,
    }));
  };

  const selectNewAddress = () => {
    userEditedRef.current = true;
    setSelectedAddressId(null);
    setValues((v) => ({
      ...v,
      cityId: null,
      area: "",
      addressLine: "",
      landmark: "",
    }));
    window.requestAnimationFrame(() => document.getElementById(fieldIds.addressLine)?.focus());
  };

  const focusField = (name: FieldName) => {
    window.requestAnimationFrame(() => document.getElementById(fieldIds[name])?.focus());
  };

  const showSubmitError = (err: SubmitError) => {
    setSubmitError(err);
    if (err) window.requestAnimationFrame(() => errorRef.current?.scrollIntoView({ block: "center", behavior: "smooth" }));
  };

  const handleApplyCoupon = (code: string) => {
    const trimmed = code.trim().toUpperCase();
    if (!trimmed) return;
    if (trimmed === activeCoupon) {
      setQuoteRetry((n) => n + 1);
      return;
    }
    setActiveCoupon(trimmed);
  };

  const handleRemoveCoupon = () => {
    clearStoredCouponCode();
    setActiveCoupon(null);
  };

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || !data || quote.status === "loading") return;
    setSubmitError(null);

    const appliedCouponCode = data.quote.appliedCoupon?.code ?? null;
    const payload = {
      idempotencyKey: getCheckoutAttemptKey(),
      items: items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })),
      addressId: selectedAddressId,
      customerName: values.customerName,
      phone: values.phone,
      alternatePhone: values.alternatePhone.trim() === "" ? null : values.alternatePhone.trim(),
      email: values.email.trim() === "" ? null : values.email.trim(),
      cityId: values.cityId ?? 0,
      area: values.area.trim() === "" ? null : values.area.trim(),
      addressLine: values.addressLine,
      landmark: values.landmark.trim() === "" ? null : values.landmark.trim(),
      notes: values.notes.trim() === "" ? null : values.notes,
      couponCode: appliedCouponCode,
      paymentMethod,
      pushEndpoint: getSavedPushEndpoint(),
    };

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
      showSubmitError({
        code: "VALIDATION_ERROR",
        message: parsed.error.issues[0]?.message ?? t("errors.validation"),
      });
      return;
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
      void syncPushForOrder(result.orderNumber, result.token);
      clearCheckoutAttemptKey();
      clearStoredCouponCode();
      clearCart();
      setPlaced(true);
      if (result.redirectUrl) {
        router.replace(result.redirectUrl);
        return;
      }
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
        if (
          ["STOCK_CHANGED", "ITEM_UNAVAILABLE", "PAYMENT_METHOD_UNAVAILABLE", "INVALID_COUPON", "COUPON_EXHAUSTED"].includes(
            err.code,
          )
        ) {
          if (err.code === "INVALID_COUPON" || err.code === "COUPON_EXHAUSTED") {
            clearStoredCouponCode();
            setActiveCoupon(null);
          }
          setQuoteRetry((n) => n + 1);
        }
      }
    } finally {
      setSubmitting(false);
    }
  }

  const selectedCity = React.useMemo(
    () => cities?.find((c) => c.id === values.cityId) ?? null,
    [cities, values.cityId],
  );
  const availableAreas = React.useMemo(
    () => getAreasForCity(selectedCity?.name),
    [selectedCity],
  );

  const isEmpty = isReady && items.length === 0 && !placed;

  const heading = (
    <div className="flex flex-col gap-1">
      <p className="text-xs font-semibold tracking-widest text-brand uppercase">{t("checkout.heading")}</p>
      <h1 className="font-heading text-2xl font-semibold tracking-tight lg:text-3xl">{t("checkout.placeOrder")}</h1>
    </div>
  );

  return (
    <CheckoutShell>
      {data && isReady && couponInitialized && !placed && !isEmpty ? null : heading}

      {!isReady || !couponInitialized || (!data && quote.status === "loading" && !isEmpty) ? (
        <CheckoutSkeleton />
      ) : placed ? (
        <div role="status" className="flex items-center gap-3 rounded-xl bg-card p-5 text-sm shadow-card">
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
          className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12 lg:gap-10"
        >
          <CheckoutSummary
            data={data}
            refreshing={quote.status === "loading"}
            submitting={submitting}
            quoteFailed={quote.status === "error"}
            activeCoupon={activeCoupon}
            onApplyCoupon={handleApplyCoupon}
            onRemoveCoupon={handleRemoveCoupon}
            onRetry={() => setQuoteRetry((n) => n + 1)}
          />

          <div className="flex min-w-0 flex-col gap-5 lg:col-span-8 lg:col-start-1 lg:row-start-1">
            {heading}
            {submitError ? (
              <div
                ref={errorRef}
                role="alert"
                data-testid="checkout-error"
                data-code={submitError.code}
                className="flex items-start gap-3 rounded-xl bg-destructive-soft p-4 text-destructive-soft-foreground"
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
                className="flex items-start gap-3 rounded-xl bg-warning-soft p-4 text-warning-soft-foreground"
              >
                <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0" />
                <ul className="flex flex-col gap-0.5 text-sm">
                  {data.quote.warnings.map((w) => (
                    <li key={`${w.code}:${w.variantId}`}>{w.message}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            {/* Saved-address quick picker for signed-in users; guest sign-in hint otherwise */}
            {!sessionPending ? (
              session?.user && savedAddresses && savedAddresses.length > 0 ? (
                <section
                  aria-label={t("checkout.address.savedHeading")}
                  data-testid="saved-addresses-picker"
                  className="flex flex-col gap-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <MapPin aria-hidden className="size-4 text-brand" />
                      <h2 className="text-sm font-semibold tracking-tight">{t("checkout.address.savedHeading")}</h2>
                    </div>
                    {selectedAddressId ? (
                      <span className="text-xs text-brand">{t("checkout.address.selectedHint")}</span>
                    ) : null}
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {savedAddresses.map((addr) => {
                      const active = selectedAddressId === addr.id;
                      return (
                        <button
                          key={addr.id}
                          type="button"
                          onClick={() => selectSavedAddress(addr)}
                          data-testid={`saved-address-${addr.id}`}
                          aria-pressed={active}
                          className={cn(
                            "flex min-h-11 flex-col justify-between gap-2 rounded-xl p-3.5 text-left transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
                            active
                              ? "bg-card shadow-card"
                              : "bg-surface-mid hover:bg-surface-high",
                          )}
                        >
                          <div className="flex w-full items-center justify-between gap-2">
                            <span className="truncate text-xs font-semibold tracking-wider text-brand uppercase">
                              {addr.label || addr.cityName}
                              {addr.isDefault ? ` · ${t("account.addresses.defaultBadge")}` : ""}
                            </span>
                            <CheckCircle2
                              aria-hidden
                              className={cn("size-4 shrink-0", active ? "text-brand" : "text-muted-foreground/30")}
                            />
                          </div>
                          <div className="flex flex-col gap-0.5">
                            <p className="truncate text-xs font-medium text-foreground">{addr.fullName}</p>
                            <p className="line-clamp-2 text-xs text-muted-foreground">
                              {addr.addressLine}, {addr.cityName}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={selectNewAddress}
                      data-testid="use-new-address"
                      aria-pressed={selectedAddressId === null}
                      className={cn(
                        "flex min-h-11 flex-col items-center justify-center gap-1.5 rounded-xl p-3.5 text-center transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
                        selectedAddressId === null
                          ? "bg-card text-foreground shadow-card"
                          : "bg-surface-mid text-muted-foreground hover:bg-surface-high hover:text-foreground",
                      )}
                    >
                      <Plus aria-hidden className="size-4" />
                      <span className="text-xs font-medium">{t("checkout.address.useNew")}</span>
                    </button>
                  </div>
                </section>
              ) : !session?.user ? (
                <div data-testid="checkout-guest-banner" className="-mt-4 flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="text-muted-foreground">{t("checkout.guest.mode")}</span>
                  <span className="flex items-center gap-1.5 text-muted-foreground">
                    {t("checkout.guest.haveAccount")}
                    <Link
                      href="/account/login?next=/checkout"
                      className="inline-flex min-h-11 items-center font-semibold text-brand underline-offset-4 hover:underline lg:min-h-0"
                    >
                      {t("auth.tab.signIn")}
                    </Link>
                  </span>
                </div>
              ) : null
            ) : null}

            <section className="flex flex-col gap-4 rounded-xl bg-card p-5 shadow-card sm:p-6">
              <FieldSet>
                <FieldLegend className="mb-5">
                  <StepHeading step={1} title={t("checkout.contact.heading")} />
                </FieldLegend>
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
                      aria-describedby={errors.customerName ? `${fieldIds.customerName}-error` : undefined}
                      onChange={(e) => set("customerName", e.target.value)}
                    />
                    {errors.customerName ? <FieldError id={`${fieldIds.customerName}-error`}>{errors.customerName}</FieldError> : null}
                  </Field>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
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
                        aria-describedby={errors.phone ? `checkout-phone-hint ${fieldIds.phone}-error` : "checkout-phone-hint"}
                        onChange={(e) => set("phone", e.target.value)}
                      />
                      <FieldDescription id="checkout-phone-hint">{t("checkout.field.phoneHint")}</FieldDescription>
                      {errors.phone ? <FieldError id={`${fieldIds.phone}-error`}>{errors.phone}</FieldError> : null}
                    </Field>

                    <Field data-invalid={Boolean(errors.alternatePhone)}>
                      <FieldLabel htmlFor={fieldIds.alternatePhone}>{t("checkout.field.alternatePhone")}</FieldLabel>
                      <Input
                        id={fieldIds.alternatePhone}
                        name="alternatePhone"
                        type="tel"
                        inputMode="tel"
                        autoComplete="tel"
                        placeholder={t("checkout.field.phonePlaceholder")}
                        value={values.alternatePhone}
                        maxLength={20}
                        aria-invalid={Boolean(errors.alternatePhone)}
                        aria-describedby={errors.alternatePhone ? `checkout-alt-phone-hint ${fieldIds.alternatePhone}-error` : "checkout-alt-phone-hint"}
                        onChange={(e) => set("alternatePhone", e.target.value)}
                      />
                      <FieldDescription id="checkout-alt-phone-hint">
                        {t("checkout.field.alternatePhoneHint")}
                      </FieldDescription>
                      {errors.alternatePhone ? <FieldError id={`${fieldIds.alternatePhone}-error`}>{errors.alternatePhone}</FieldError> : null}
                    </Field>
                  </div>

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
                      aria-describedby={errors.email ? `${fieldIds.email}-error` : undefined}
                      onChange={(e) => set("email", e.target.value)}
                    />
                    <FieldDescription>{t("checkout.field.emailHint")}</FieldDescription>
                    {errors.email ? <FieldError id={`${fieldIds.email}-error`}>{errors.email}</FieldError> : null}
                  </Field>
                </FieldGroup>
              </FieldSet>
            </section>

            <section className="flex flex-col gap-4 rounded-xl bg-card p-5 shadow-card sm:p-6">
              <FieldSet>
                <FieldLegend className="mb-5">
                  <StepHeading step={2} title={t("checkout.delivery.heading")} />
                </FieldLegend>
                <FieldGroup>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <Field data-invalid={Boolean(errors.cityId)}>
                      <FieldLabel htmlFor={fieldIds.cityId}>{t("checkout.field.city")}</FieldLabel>
                      <CityPicker
                        cities={cities}
                        failed={citiesError}
                        value={values.cityId}
                        invalid={Boolean(errors.cityId)}
                        onChange={(id) => set("cityId", id)}
                      />
                      {errors.cityId ? <FieldError id={`${fieldIds.cityId}-error`}>{errors.cityId}</FieldError> : null}
                    </Field>

                    <Field data-invalid={Boolean(errors.area)}>
                      <FieldLabel htmlFor={fieldIds.area}>{t("checkout.field.area")}</FieldLabel>
                      <AreaPicker
                        citySelected={Boolean(selectedCity)}
                        areas={availableAreas}
                        value={values.area}
                        invalid={Boolean(errors.area)}
                        onChange={(area) => set("area", area)}
                      />
                      {errors.area ? <FieldError id={`${fieldIds.area}-error`}>{errors.area}</FieldError> : null}
                    </Field>
                  </div>

                  <Field data-invalid={Boolean(errors.addressLine)}>
                    <FieldLabel htmlFor={fieldIds.addressLine}>{t("checkout.field.address")}</FieldLabel>
                    <Textarea
                      id={fieldIds.addressLine}
                      name="addressLine"
                      autoComplete="street-address"
                      rows={2}
                      maxLength={300}
                      placeholder={t("checkout.field.addressPlaceholder")}
                      value={values.addressLine}
                      aria-invalid={Boolean(errors.addressLine)}
                      aria-describedby={errors.addressLine ? `${fieldIds.addressLine}-error` : undefined}
                      onChange={(e) => set("addressLine", e.target.value)}
                    />
                    {errors.addressLine ? <FieldError id={`${fieldIds.addressLine}-error`}>{errors.addressLine}</FieldError> : null}
                  </Field>

                  <Field data-invalid={Boolean(errors.landmark)}>
                    <FieldLabel htmlFor={fieldIds.landmark}>{t("checkout.field.landmark")}</FieldLabel>
                    <Input
                      id={fieldIds.landmark}
                      name="landmark"
                      value={values.landmark}
                      maxLength={160}
                      placeholder={t("checkout.field.landmarkPlaceholder")}
                      aria-invalid={Boolean(errors.landmark)}
                      aria-describedby={errors.landmark ? `${fieldIds.landmark}-error` : undefined}
                      onChange={(e) => set("landmark", e.target.value)}
                    />
                    {errors.landmark ? <FieldError id={`${fieldIds.landmark}-error`}>{errors.landmark}</FieldError> : null}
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
                      aria-describedby={errors.notes ? `${fieldIds.notes}-error` : undefined}
                      onChange={(e) => set("notes", e.target.value)}
                    />
                    {errors.notes ? <FieldError id={`${fieldIds.notes}-error`}>{errors.notes}</FieldError> : null}
                  </Field>
                </FieldGroup>
              </FieldSet>
            </section>

            <section className="flex flex-col gap-4 rounded-xl bg-card p-5 shadow-card sm:p-6">
              <FieldSet>
                <FieldLegend className="mb-5">
                  <StepHeading step={3} title={t("checkout.payment.heading")} />
                </FieldLegend>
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
                        className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg bg-surface p-4 transition-colors hover:bg-surface-mid has-data-checked:bg-surface-mid data-disabled:cursor-not-allowed data-disabled:opacity-75 data-disabled:hover:bg-surface"
                      >
                        <RadioGroupItem
                          id={id}
                          value={option.method}
                          disabled={!option.available}
                          className="mt-0.5 bg-surface-lowest data-checked:border-brand data-checked:bg-brand"
                        />
                        <span className="flex min-w-0 flex-1 flex-col gap-1">
                          <span className="flex flex-wrap items-center justify-between gap-2 font-medium">
                            <span className="text-sm">{t(paymentLabelKeys[option.method])}</span>
                            {option.method === "cod" && option.available ? (
                              <Badge className="bg-brand-container text-brand-container-foreground">{t("checkout.payment.recommended")}</Badge>
                            ) : null}
                          </span>
                          {option.available ? (
                            <span className="text-xs text-muted-foreground">{t(paymentHintKeys[option.method])}</span>
                          ) : (
                            <span
                              className="text-xs text-muted-foreground"
                              data-testid={option.method === "cod" ? "cod-reason" : `payment-reason-${option.method}`}
                              data-reason={option.reasonCode ?? undefined}
                            >
                              {option.reason ?? t("checkout.error.paymentUnavailable")}
                            </span>
                          )}
                        </span>
                      </label>
                    );
                  })}
                </RadioGroup>
              </FieldSet>

              {selectedOption?.available && selectedOption.method !== "cod" ? (
                <p
                  data-testid="online-payment-note"
                  className="flex items-start gap-2 rounded-lg bg-info-soft px-3.5 py-2.5 text-sm text-info-soft-foreground"
                >
                  <Info aria-hidden className="mt-0.5 size-4 shrink-0 text-info" />
                  <span>{t("checkout.payment.pendingOnlineNote")}</span>
                </p>
              ) : null}

              {data.quote.openParcelText ? (
                <p className="flex items-start gap-2 rounded-lg bg-brand-soft px-3.5 py-2.5 text-sm text-brand-soft-foreground lg:hidden">
                  <PackageCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-brand" />
                  <span>{data.quote.openParcelText}</span>
                </p>
              ) : null}
            </section>

            <PlaceOrder
              data={data}
              refreshing={quote.status === "loading"}
              submitting={submitting}
              canPlace={data.quote.canCheckout && Boolean(selectedOption?.available)}
            />
          </div>
        </form>
      )}
    </CheckoutShell>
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
          aria-describedby={invalid ? `${fieldIds.cityId}-error` : undefined}
          disabled={!cities}
          className="h-11 w-full justify-between border-input bg-field font-normal transition-colors hover:bg-surface-mid aria-expanded:bg-surface-mid aria-invalid:border-destructive lg:h-9"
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
                  {/* Keep province and COD indicator aria-hidden so option accessible name stays strictly city.name */}
                  <span aria-hidden className="text-xs text-muted-foreground">
                    {city.province}
                    {city.codEnabled ? " · COD" : ""}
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

function AreaPicker({
  citySelected,
  areas,
  value,
  invalid,
  onChange,
}: {
  citySelected: boolean;
  areas: readonly string[];
  value: string;
  invalid: boolean;
  onChange: (area: string) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");

  if (!citySelected) {
    return (
      <Button
        id={fieldIds.area}
        type="button"
        variant="outline"
        role="combobox"
        aria-expanded={false}
        aria-invalid={invalid}
        aria-describedby={invalid ? `${fieldIds.area}-error` : undefined}
        disabled
        className="h-11 w-full justify-between border-input bg-field font-normal aria-invalid:border-destructive lg:h-9"
      >
        <span className="truncate text-muted-foreground">{t("checkout.field.areaSelectCityFirst")}</span>
        <ChevronsUpDown aria-hidden className="size-4 shrink-0 opacity-60" />
      </Button>
    );
  }

  if (areas.length === 0) {
    return (
      <Input
        id={fieldIds.area}
        name="area"
        value={value}
        maxLength={120}
        placeholder={t("checkout.field.areaInputPlaceholder")}
        aria-invalid={invalid}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  }

  const trimmed = query.trim();
  const hasExactMatch = areas.some((a) => a.toLowerCase() === trimmed.toLowerCase());

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) setQuery("");
        setOpen(next);
      }}
    >
      <PopoverTrigger asChild>
        <Button
          id={fieldIds.area}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-invalid={invalid}
          className="h-11 w-full justify-between border-transparent bg-field font-normal transition-colors hover:bg-surface-mid aria-expanded:bg-surface-mid aria-invalid:border-destructive lg:h-9"
        >
          <span className={value ? "truncate" : "truncate text-muted-foreground"}>
            {value || t("checkout.field.areaPlaceholder")}
          </span>
          <ChevronsUpDown aria-hidden className="size-4 shrink-0 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-(--radix-popover-trigger-width) p-0">
        <Command>
          <CommandInput
            placeholder={t("checkout.field.areaSearch")}
            value={query}
            onValueChange={setQuery}
          />
          <CommandList>
            <CommandEmpty>{t("checkout.field.areaEmpty")}</CommandEmpty>
            <CommandGroup>
              {trimmed.length > 0 && !hasExactMatch ? (
                <CommandItem
                  key={`__custom__:${trimmed}`}
                  value={trimmed}
                  onSelect={() => {
                    onChange(trimmed);
                    setQuery("");
                    setOpen(false);
                  }}
                >
                  <Plus aria-hidden className="size-4 shrink-0 text-brand" />
                  <span className="flex-1">{t("checkout.field.areaUseCustom", { value: trimmed })}</span>
                </CommandItem>
              ) : null}
              {areas.map((area) => (
                <CommandItem
                  key={area}
                  value={area}
                  onSelect={() => {
                    onChange(area);
                    setQuery("");
                    setOpen(false);
                  }}
                >
                  <Check aria-hidden className={area === value ? "size-4" : "size-4 opacity-0"} />
                  <span className="flex-1">{area}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/** Checkout page container: no breadcrumb, the checkout layout already shows "Back to bag". */
export function CheckoutShell({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-6 sm:px-6 lg:py-10">{children}</div>;
}

function StepHeading({ step, title }: { step: number; title: string }) {
  return (
    <span className="flex items-center gap-3 font-heading text-lg font-semibold">
      <span
        aria-hidden
        className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground tabular-nums"
      >
        {String(step).padStart(2, "0")}
      </span>
      <span>
        <span className="sr-only">{t("checkout.step", { step })} </span>
        {title}
      </span>
    </span>
  );
}

// Order summary: sticky on the right from lg; below lg it sits above the form as a collapsible
// "Show order summary · Rs. X" bar. One copy in the DOM, so test ids and totals exist once.
function CheckoutSummary({
  data,
  refreshing,
  submitting,
  quoteFailed,
  activeCoupon,
  onApplyCoupon,
  onRemoveCoupon,
  onRetry,
}: {
  data: CheckoutQuoteResult;
  refreshing: boolean;
  submitting: boolean;
  quoteFailed: boolean;
  activeCoupon: string | null;
  onApplyCoupon: (code: string) => void;
  onRemoveCoupon: () => void;
  onRetry: () => void;
}) {
  const [open, setOpen] = React.useState(false);
  const [couponInput, setCouponInput] = React.useState("");
  const { quote } = data;
  const { delivery } = quote;
  const itemCount = quote.lines.reduce((n, l) => n + l.quantity, 0);

  React.useEffect(() => {
    if (quote.appliedCoupon) {
      setCouponInput("");
    }
  }, [quote.appliedCoupon]);

  const applyCoupon = () => {
    if (refreshing || !couponInput.trim()) return;
    onApplyCoupon(couponInput);
  };

  return (
    <aside
      aria-label={t("checkout.summary.heading")}
      aria-busy={refreshing}
      className="flex h-fit flex-col rounded-xl bg-card shadow-card lg:sticky lg:top-24 lg:col-span-4 lg:col-start-9 lg:row-start-1"
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls="checkout-summary-body checkout-summary-totals"
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-12 w-full items-center justify-between gap-3 rounded-t-xl px-4 py-3 text-left text-sm font-medium transition-colors hover:bg-surface/60 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none lg:hidden"
      >
        <span className="flex items-center gap-2 text-brand">
          <ShoppingBag aria-hidden className="size-4" />
          {open ? t("checkout.summary.hide") : t("checkout.summary.show")}
          <ChevronDown
            aria-hidden
            className={`size-4 transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
          />
        </span>
        <span className="font-semibold tabular-nums">{formatPKR(quote.grandTotal)}</span>
      </button>

      <div
        id="checkout-summary-body"
        className={`${open ? "flex border-t" : "hidden"} flex-col gap-4 px-5 pt-5 pb-4 sm:px-6 sm:pt-6 lg:flex lg:border-t-0 lg:px-6 lg:pt-6 lg:pb-0`}
      >
        <h2 className="flex items-baseline justify-between gap-2 font-heading text-lg font-semibold">
          {t("checkout.summary.heading")}
          <span className="text-sm font-normal text-muted-foreground tabular-nums">
            {itemCount === 1 ? t("cart.itemCountOne") : t("cart.itemCountMany", { count: itemCount })}
          </span>
        </h2>

        <ul className="flex flex-col gap-4" aria-label={t("checkout.summary.items")}>
          {quote.lines.map((line) => (
            <li
              key={line.variantId}
              className="flex items-start gap-3"
              data-testid="checkout-line"
              data-variant-id={line.variantId}
            >
              <ItemThumb image={line.image} className="w-16 shrink-0" sizes="64px" />
              <div className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="line-clamp-2 leading-snug font-medium text-foreground">
                      {line.productName}
                    </span>
                    {line.variantLabel ? (
                      <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                        {line.variantLabel}
                      </span>
                    ) : null}
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={submitting}
                    aria-label={`${t("cart.remove")} ${line.productName}`}
                    data-testid="checkout-line-remove"
                    className="-me-2 -mt-1.5 min-h-11 min-w-11 shrink-0 text-muted-foreground hover:bg-destructive-soft/60 hover:text-destructive lg:size-7 lg:min-h-0 lg:min-w-0"
                    onClick={() => {
                      removeCartItem(line.variantId);
                      toast.success(t("cart.removed", { name: line.productName }));
                    }}
                  >
                    <Trash2 aria-hidden className="size-3.5" />
                  </Button>
                </div>

                <div className="flex flex-wrap items-baseline gap-1.5 text-xs tabular-nums">
                  <span className={line.onSale ? "font-medium text-sale" : "text-muted-foreground"}>
                    {formatPKR(line.unitPrice)}
                  </span>
                  {line.onSale ? (
                    <s className="text-muted-foreground">{formatPKR(line.listPrice)}</s>
                  ) : null}
                </div>

                {line.outOfStock ? (
                  <span className="text-xs font-medium text-destructive">{t("cart.stock.outOfStock")}</span>
                ) : line.atMaxStock || line.lowStock ? (
                  <span className="text-xs font-medium text-warning">
                    {t("cart.stock.onlyLeft", { count: line.availableStock })}
                  </span>
                ) : null}

                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <div
                    role="group"
                    aria-label={t("cart.qty.label")}
                    className="inline-flex items-center gap-0.5 rounded-lg bg-surface p-0.5"
                  >
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={t("cart.qty.decrease")}
                      data-testid="checkout-line-decrease"
                      disabled={submitting || line.outOfStock || line.quantity <= 1}
                      className="min-h-11 min-w-11 rounded-md hover:bg-surface-lowest lg:size-7 lg:min-h-0 lg:min-w-0"
                      onClick={() =>
                        setCartItemQuantity(line.variantId, line.quantity - 1, line.availableStock)
                      }
                    >
                      <Minus aria-hidden className="size-3.5" />
                    </Button>
                    <span
                      className="min-w-6 text-center text-xs font-semibold tabular-nums"
                      data-testid="checkout-line-qty"
                    >
                      {line.quantity}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={t("cart.qty.increase")}
                      data-testid="checkout-line-increase"
                      disabled={
                        submitting ||
                        line.outOfStock ||
                        line.atMaxStock ||
                        line.quantity >= line.availableStock
                      }
                      className="min-h-11 min-w-11 rounded-md hover:bg-surface-lowest lg:size-7 lg:min-h-0 lg:min-w-0"
                      onClick={() =>
                        setCartItemQuantity(line.variantId, line.quantity + 1, line.availableStock)
                      }
                    >
                      <Plus aria-hidden className="size-3.5" />
                    </Button>
                  </div>

                  <span
                    className="text-sm font-semibold tabular-nums"
                    data-testid="checkout-line-total"
                  >
                    {formatPKR(line.lineTotal)}
                  </span>
                </div>
              </div>
            </li>
          ))}
        </ul>

        <Separator className="hidden lg:block" />
      </div>

      {/* Always-visible promo code input (div instead of nested form because CheckoutSummary lives inside #checkout-form) */}
      <div
        data-testid="checkout-coupon-section"
        className="flex flex-col gap-2 border-t px-4 py-3.5 sm:px-5 lg:border-t-0 lg:px-6 lg:py-4"
      >
        <label
          htmlFor="checkout-coupon-input"
          className="flex items-center gap-1.5 text-xs font-medium tracking-wider text-muted-foreground uppercase"
        >
          <Tag aria-hidden className="size-3.5 text-brand" />
          {t("cart.coupon.label")}
        </label>
        <div className="flex gap-2">
          <Input
            id="checkout-coupon-input"
            data-testid="checkout-coupon-input"
            value={couponInput}
            onChange={(e) => setCouponInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                applyCoupon();
              }
            }}
            placeholder={t("cart.coupon.placeholder")}
            maxLength={64}
            className="min-h-11 min-w-0 flex-1 uppercase placeholder:normal-case lg:h-9 lg:min-h-0"
          />
          <Button
            type="button"
            variant="secondary"
            data-testid="checkout-coupon-apply"
            disabled={refreshing || couponInput.trim().length === 0}
            onClick={applyCoupon}
            className="min-h-11 shrink-0 px-4 lg:h-9 lg:min-h-0"
          >
            {refreshing && activeCoupon ? t("cart.coupon.applying") : t("cart.coupon.apply")}
          </Button>
        </div>

        {quote.appliedCoupon ? (
          <div
            data-testid="checkout-coupon-pill"
            className="inline-flex w-fit items-center gap-1.5 rounded-full bg-brand-soft py-1 ps-3 pe-1.5 text-xs font-medium text-brand-soft-foreground"
          >
            <Tag aria-hidden className="size-3.5 shrink-0 text-brand" />
            <span className="tabular-nums">
              {quote.appliedCoupon.code} · -{formatPKR(quote.appliedCoupon.discountPaisa)}
            </span>
            <button
              type="button"
              onClick={onRemoveCoupon}
              aria-label={t("cart.coupon.remove")}
              data-testid="checkout-coupon-remove"
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-brand-soft-foreground transition-colors hover:bg-brand/15 hover:text-foreground lg:size-6 lg:min-h-0 lg:min-w-0"
            >
              <X aria-hidden className="size-3.5" />
            </button>
          </div>
        ) : null}

        {quote.couponError ? (
          <p role="alert" data-testid="checkout-coupon-error" className="text-xs font-medium text-destructive">
            {quote.couponError}
          </p>
        ) : null}
      </div>

      <div
        id="checkout-summary-totals"
        className={`${open ? "flex border-t" : "hidden"} flex-col gap-4 px-5 py-4 sm:px-6 sm:pb-6 lg:flex lg:border-t-0 lg:px-6 lg:pt-0 lg:pb-6`}
      >
        <Separator className="hidden lg:block" />

        <dl className="flex flex-col gap-2.5">
          <SummaryRow label={t("cart.summary.subtotal")} testId="checkout-subtotal">
            {formatPKR(quote.subtotal)}
          </SummaryRow>
          {quote.discountTotal > 0 ? (
            <SummaryRow
              label={
                quote.appliedCoupon
                  ? `${t("cart.summary.discount")} (${quote.appliedCoupon.code})`
                  : t("cart.summary.discount")
              }
              testId="checkout-discount"
            >
              <span className="text-brand">-{formatPKR(quote.discountTotal)}</span>
            </SummaryRow>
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
          <div>
            <span className="font-semibold">{t("cart.summary.total")}</span>
            {quote.pricesIncludeTax ? (
              <p className="text-[11px] text-muted-foreground">
                {quote.taxTotal > 0
                  ? t("cart.summary.includesGst", { amount: formatPKR(quote.taxTotal) })
                  : t("cart.summary.pricesIncludeGst")}
              </p>
            ) : null}
          </div>
          <span id="checkout-total" className="font-heading text-xl font-bold tabular-nums" data-testid="checkout-total">
            {formatPKR(quote.grandTotal)}
          </span>
        </div>

        {quote.openParcelText ? (
          <div className="flex items-start gap-2.5 rounded-xl bg-brand-soft p-3.5 text-xs text-brand-soft-foreground">
            <PackageCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-brand" />
            <span className="leading-relaxed font-medium">{quote.openParcelText}</span>
          </div>
        ) : null}
      </div>

      {quoteFailed ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3 text-sm text-destructive sm:px-5"
        >
          <span>{t("checkout.error.quote")}</span>
          <Button type="button" variant="outline" size="sm" className="min-h-11 lg:h-8 lg:min-h-0" onClick={onRetry}>
            {t("cart.error.retry")}
          </Button>
        </div>
      ) : null}
    </aside>
  );
}

function PlaceOrder({
  data,
  refreshing,
  submitting,
  canPlace,
}: {
  data: CheckoutQuoteResult;
  refreshing: boolean;
  submitting: boolean;
  canPlace: boolean;
}) {
  const { quote } = data;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-muted-foreground">
        <span>
          {t("checkout.legal.prefix")}{" "}
          <Link href={routes.page("terms-and-conditions")} className="text-foreground underline underline-offset-2 hover:text-brand">
            {t("nav.termsConditions")}
          </Link>
          {", "}
          <Link href={routes.page("privacy-policy")} className="text-foreground underline underline-offset-2 hover:text-brand">
            {t("nav.privacyPolicy")}
          </Link>
          {` ${t("checkout.legal.and")} `}
          <Link
            href={routes.page("return-exchange-policy")}
            className="text-foreground underline underline-offset-2 hover:text-brand"
          >
            {t("checkout.legal.returns")}
          </Link>
          .
        </span>
      </p>
      {/* Accessible name stays "Place order"; total is announced via aria-describedby. */}
      <Button
        type="submit"
        size="lg"
        className="h-12 w-full rounded-xl text-base lg:h-12"
        disabled={!canPlace || submitting || refreshing}
        aria-describedby="checkout-total"
      >
        {submitting ? <Spinner /> : null}
        {submitting ? t("checkout.placing") : t("checkout.placeOrder")}
        {submitting ? null : (
          <span aria-hidden className="flex items-center gap-1.5 tabular-nums">
            {` — ${formatPKR(quote.grandTotal)}`}
            <ArrowRight className="size-4" />
          </span>
        )}
      </Button>
      {!quote.canCheckout ? <p className="text-xs text-destructive">{t("checkout.error.cantCheckout")}</p> : null}
    </div>
  );
}

function EmptyCheckout() {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl bg-surface px-6 py-12 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <ShoppingBag aria-hidden className="size-6" />
      </span>
      <h2 className="font-heading text-lg font-semibold">{t("checkout.empty.title")}</h2>
      <p className="max-w-sm text-sm text-muted-foreground">{t("checkout.empty.body")}</p>
      <div className="mt-2 flex flex-wrap justify-center gap-2">
        <Button asChild className="min-h-11">
          <Link href="/">{t("cart.empty.cta")}</Link>
        </Button>
        <Button asChild variant="outline" className="min-h-11">
          <MyOrdersLink>{t("orders.ui.navMyOrders")}</MyOrdersLink>
        </Button>
      </div>
    </div>
  );
}

function QuoteFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-destructive-soft p-5 text-destructive-soft-foreground"
    >
      <p className="text-sm font-medium">{t("checkout.error.quote")}</p>
      <Button type="button" variant="outline" className="min-h-11 lg:h-9 lg:min-h-0" onClick={onRetry}>
        {t("cart.error.retry")}
      </Button>
    </div>
  );
}

export function CheckoutSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:gap-10" aria-hidden>
      <div className="flex flex-col gap-6 lg:col-span-8">
        {[3, 3, 1].map((rows, i) => (
          <div key={i} className="flex flex-col gap-4 rounded-xl bg-card p-5 shadow-card sm:p-6">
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
      <div className="flex h-fit flex-col gap-3 rounded-xl bg-card p-5 shadow-card sm:p-6 lg:col-span-4">
        <Skeleton className="h-5 w-32" />
        {[0, 1].map((i) => (
          <div key={i} className="flex gap-3">
            <Skeleton className="aspect-square w-14 rounded-lg" />
            <div className="flex flex-1 flex-col gap-2">
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-3 w-1/3" />
            </div>
          </div>
        ))}
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-6 w-full" />
        <Skeleton className="h-12 w-full" />
      </div>
    </div>
  );
}

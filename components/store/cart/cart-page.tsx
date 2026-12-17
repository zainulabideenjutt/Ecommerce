"use client";

import * as React from "react";
import Link from "next/link";
import ArrowRight from "lucide-react/icons/arrow-right";
import Banknote from "lucide-react/icons/banknote";
import Minus from "lucide-react/icons/minus";
import Package from "lucide-react/icons/package";
import PackageCheck from "lucide-react/icons/package-check";
import Plus from "lucide-react/icons/plus";
import ShoppingBag from "lucide-react/icons/shopping-bag";
import Tag from "lucide-react/icons/tag";
import Trash2 from "lucide-react/icons/trash-2";
import TriangleAlert from "lucide-react/icons/triangle-alert";
import Truck from "lucide-react/icons/truck";
import X from "lucide-react/icons/x";
import { toast } from "sonner";
import { reconcileCartWithQuote, removeCartItem, setCartItemQuantity, useCartItems } from "@/client/cart-store";
import {
  clearStoredCouponCode,
  getStoredCouponCode,
  setStoredCouponCode,
} from "@/components/store/cart/coupon-storage";
import { routes } from "@/components/store/links";
import { ProductCard } from "@/components/store/product-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import type { CartQuoteDelivery, CartQuoteLine, CartQuoteResult, CartQuoteWarning } from "@/shared/cart";
import { formatPKR } from "@/shared/money";
import type { StorefrontProductCard } from "@/shared/storefront";

// FR-5.1, FR-5.2, FR-5.4, FR-S.3, D6, NFR-15: the bag is stored in the browser, but every price,
// coupon discount, stock cap and total shown here comes from POST /api/cart/quote.

type QuoteState =
  | { status: "idle" }
  | { status: "loading"; data: CartQuoteResult | null }
  | { status: "ready"; data: CartQuoteResult }
  | { status: "error"; data: CartQuoteResult | null };

const warningKey = (w: CartQuoteWarning) => `${w.code}:${w.variantId}`;

async function fetchQuote(
  items: { variantId: number; quantity: number }[],
  couponCode: string | null,
  signal: AbortSignal,
) {
  const res = await fetch("/api/cart/quote", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ items, couponCode: couponCode || null }),
    signal,
  });
  if (!res.ok) throw new Error(`Quote failed (${res.status})`);
  return (await res.json()) as CartQuoteResult;
}

export function CartPage({ popularProducts }: { popularProducts: StorefrontProductCard[] }) {
  const { items, isReady } = useCartItems();
  const [quote, setQuote] = React.useState<QuoteState>({ status: "idle" });
  const [warnings, setWarnings] = React.useState<CartQuoteWarning[]>([]);
  const [retryToken, setRetryToken] = React.useState(0);
  const [activeCoupon, setActiveCoupon] = React.useState<string | null>(null);
  const [couponInitialized, setCouponInitialized] = React.useState(false);

  React.useEffect(() => {
    setActiveCoupon(getStoredCouponCode());
    setCouponInitialized(true);
  }, []);

  const itemsKey = items.map((i) => `${i.variantId}:${i.quantity}`).join(",");

  React.useEffect(() => {
    if (!isReady || !couponInitialized) return;
    if (items.length === 0) {
      setQuote({ status: "idle" });
      return;
    }
    const controller = new AbortController();
    setQuote((prev) => ({ status: "loading", data: "data" in prev ? prev.data : null }));
    fetchQuote(
      items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })),
      activeCoupon,
      controller.signal,
    )
      .then((data) => {
        if (controller.signal.aborted) return;
        if (data.warnings.length > 0) {
          setWarnings((prev) => {
            const map = new Map(prev.map((w) => [warningKey(w), w]));
            for (const w of data.warnings) map.set(warningKey(w), w);
            return [...map.values()];
          });
        }
        if (data.appliedCoupon) {
          setStoredCouponCode(data.appliedCoupon.code);
        } else if (activeCoupon && data.couponError) {
          clearStoredCouponCode();
        }
        setQuote({ status: "ready", data });
        reconcileCartWithQuote(data);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) return;
        setQuote((prev) => ({ status: "error", data: "data" in prev ? prev.data : null }));
      });
    return () => controller.abort();
    // itemsKey captures every change to the items that matters for the quote.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isReady, couponInitialized, itemsKey, activeCoupon, retryToken]);

  const data = "data" in quote ? quote.data : null;

  // Out-of-stock warnings only stay while the line is still out of stock and in the bag.
  const visibleWarnings = warnings.filter((w) => {
    if (w.code !== "OUT_OF_STOCK") return true;
    return data?.lines.some((l) => l.variantId === w.variantId && l.outOfStock) ?? false;
  });

  const isEmpty = isReady && items.length === 0;
  const showSkeleton = !isReady || !couponInitialized || (!data && quote.status !== "error" && !isEmpty);

  const handleApplyCoupon = (code: string) => {
    const trimmed = code.trim().toUpperCase();
    if (!trimmed) return;
    if (trimmed === activeCoupon) {
      setRetryToken((n) => n + 1);
      return;
    }
    setActiveCoupon(trimmed);
  };

  const handleRemoveCoupon = () => {
    clearStoredCouponCode();
    setActiveCoupon(null);
  };

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 sm:px-6 lg:gap-10 lg:px-12 lg:pt-8 lg:pb-20">
      <div className="flex flex-col gap-1.5">
        <p className="text-xs font-medium tracking-[0.2em] text-muted-foreground uppercase">
          01 / Checkout Preparation
        </p>
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h1 className="font-heading text-3xl font-semibold tracking-tight sm:text-4xl">{t("cart.heading")}</h1>
          {data && data.itemCount > 0 && !isEmpty ? (
            <p className="text-2xl text-muted-foreground tabular-nums sm:text-3xl" data-testid="cart-item-count">
              · {data.itemCount === 1 ? t("cart.itemCountOne") : t("cart.itemCountMany", { count: data.itemCount })}
            </p>
          ) : null}
        </div>
      </div>

      {showSkeleton ? (
        <CartSkeleton />
      ) : isEmpty ? (
        <>
          {visibleWarnings.length > 0 ? (
            <CartWarnings warnings={visibleWarnings} onDismiss={() => setWarnings([])} />
          ) : null}
          <EmptyCart popularProducts={popularProducts} />
        </>
      ) : quote.status === "error" && !data ? (
        <QuoteError onRetry={() => setRetryToken((n) => n + 1)} />
      ) : data ? (
        <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12 lg:gap-10">
          <section aria-label={t("cart.heading")} className="flex min-w-0 flex-col gap-4 lg:col-span-8">
            <FreeDeliveryBanner delivery={data.delivery} />

            {visibleWarnings.length > 0 ? (
              <CartWarnings warnings={visibleWarnings} onDismiss={() => setWarnings([])} />
            ) : null}

            {quote.status === "error" ? <QuoteError onRetry={() => setRetryToken((n) => n + 1)} compact /> : null}

            <ul className="flex flex-col gap-4">
              {data.lines.map((line) => (
                <li key={line.variantId}>
                  <CartLineRow line={line} />
                </li>
              ))}
            </ul>
          </section>

          <OrderSummary
            quote={data}
            refreshing={quote.status === "loading"}
            activeCoupon={activeCoupon}
            onApplyCoupon={handleApplyCoupon}
            onRemoveCoupon={handleRemoveCoupon}
          />
        </div>
      ) : null}
    </div>
  );
}

function FreeDeliveryBanner({ delivery }: { delivery: CartQuoteDelivery }) {
  const hasThreshold =
    delivery.chargeEnabled &&
    delivery.freeAboveEnabled &&
    delivery.freeAboveAmount !== null &&
    delivery.freeAboveAmount > 0 &&
    delivery.freeDeliveryRemaining !== null;

  if (!hasThreshold && delivery.chargeEnabled) {
    return null;
  }

  const unlocked = !delivery.chargeEnabled || (delivery.freeDeliveryRemaining ?? 0) <= 0;
  const pct = !delivery.chargeEnabled
    ? 100
    : unlocked
      ? 100
      : Math.min(
          100,
          Math.max(
            0,
            Math.round(
              (((delivery.freeAboveAmount ?? 0) - (delivery.freeDeliveryRemaining ?? 0)) /
                (delivery.freeAboveAmount ?? 1)) *
                100,
            ),
          ),
        );

  const headline = !delivery.chargeEnabled
    ? delivery.message
    : unlocked
      ? t("cart.summary.freeDeliveryUnlocked")
      : t("cart.summary.freeDeliveryRemaining", { amount: formatPKR(delivery.freeDeliveryRemaining ?? 0) });

  return (
    <div
      data-testid="cart-free-delivery"
      className={cn(
        "flex flex-col gap-3 rounded-xl p-4 sm:p-5",
        unlocked ? "bg-brand-soft text-brand-soft-foreground" : "bg-surface text-foreground",
      )}
    >
      <div className="flex items-start justify-between gap-3 sm:items-center">
        <div className="flex items-start gap-2.5 sm:items-center">
          <Truck aria-hidden className="mt-0.5 size-5 shrink-0 text-brand sm:mt-0" />
          <p className="text-sm leading-snug font-medium">
            {headline}{" "}
            {delivery.chargeEnabled && delivery.freeAboveEnabled ? (
              <span className="font-normal text-muted-foreground">— {t("cart.coupon.freeDeliveryNotice")}</span>
            ) : null}
          </p>
        </div>
        <span className="shrink-0 text-xs font-semibold tracking-wider text-brand tabular-nums">{pct}%</span>
      </div>
      <div
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={headline}
        className="h-1.5 w-full overflow-hidden rounded-full bg-surface-lowest"
      >
        <div
          className="h-full w-full origin-left rounded-full bg-brand transition-transform duration-300 ease-out motion-reduce:transition-none"
          style={{ transform: `scaleX(${pct / 100})` }}
        />
      </div>
    </div>
  );
}

function CartWarnings({ warnings, onDismiss }: { warnings: CartQuoteWarning[]; onDismiss: () => void }) {
  return (
    <div
      role="status"
      data-testid="cart-warnings"
      className="flex items-start gap-3 rounded-xl bg-highlight-soft p-4 text-highlight-soft-foreground"
    >
      <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="font-medium">{t("cart.warnings.heading")}</p>
        <ul className="flex flex-col gap-0.5 text-sm">
          {warnings.map((w) => (
            <li key={warningKey(w)}>{w.message}</li>
          ))}
        </ul>
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="-m-2 min-h-11 min-w-11 shrink-0 text-warning-soft-foreground hover:bg-warning/10 lg:size-9 lg:min-h-0 lg:min-w-0"
        aria-label={t("cart.warnings.dismiss")}
        onClick={onDismiss}
      >
        <X aria-hidden className="size-4" />
      </Button>
    </div>
  );
}

function CartLineRow({ line }: { line: CartQuoteLine }) {
  const href = `/${line.categorySlug}/${line.productSlug}`;
  const maxQty = Math.max(1, line.availableStock);
  const [draft, setDraft] = React.useState(String(line.quantity || line.requestedQuantity));

  React.useEffect(() => {
    setDraft(String(line.quantity || line.requestedQuantity));
  }, [line.quantity, line.requestedQuantity]);

  const commit = (raw: string) => {
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed) || parsed < 1) {
      setDraft(String(line.quantity));
      return;
    }
    const next = Math.min(parsed, line.availableStock);
    setDraft(String(next));
    if (next !== line.quantity) setCartItemQuantity(line.variantId, next, line.availableStock);
  };

  const remove = () => {
    removeCartItem(line.variantId);
    toast.success(t("cart.removed", { name: line.productName }));
  };

  return (
    <article
      data-testid="cart-line"
      data-variant-id={line.variantId}
      className="group flex gap-4 rounded-xl bg-card p-4 shadow-card transition-shadow hover:shadow-md sm:gap-6 sm:p-5"
    >
      <Link
        href={href}
        className="aspect-square w-24 shrink-0 overflow-hidden rounded-xl bg-surface-mid sm:w-28"
        tabIndex={-1}
        aria-hidden
      >
        {line.image ? (
          <img
            src={line.image.src}
            srcSet={line.image.srcSet}
            sizes="(min-width: 640px) 112px, 96px"
            alt=""
            width={line.image.width ?? undefined}
            height={line.image.height ?? undefined}
            className="size-full object-cover transition-transform duration-300 group-hover:scale-105 motion-reduce:transition-none"
          />
        ) : (
          <span className="flex size-full items-center justify-center text-muted-foreground">
            <Package aria-hidden className="size-6" />
          </span>
        )}
      </Link>

      <div className="flex min-w-0 flex-1 flex-col justify-between gap-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            <Link href={href} className="line-clamp-2 font-heading text-base font-semibold text-foreground hover:text-brand">
              {line.productName}
            </Link>
            {line.variantLabel ? <p className="text-sm text-muted-foreground">{line.variantLabel}</p> : null}

            {line.outOfStock ? (
              <Badge variant="destructive" className="mt-1 w-fit">
                {t("cart.stock.outOfStock")}
              </Badge>
            ) : line.atMaxStock || line.lowStock ? (
              <p
                role="status"
                className="mt-1 inline-flex w-fit items-center gap-1.5 rounded-full bg-warning-soft px-2.5 py-0.5 text-xs font-medium text-warning-soft-foreground"
                data-testid="cart-line-only-left"
              >
                <span aria-hidden className="size-1.5 rounded-full bg-warning" />
                {t("cart.stock.onlyLeft", { count: line.availableStock })}
              </p>
            ) : null}
          </div>

          <Button
            type="button"
            variant="ghost"
            className="-me-2 -mt-1 min-h-11 min-w-11 gap-1.5 px-2.5 text-muted-foreground hover:bg-destructive-soft/60 hover:text-destructive lg:h-9 lg:min-h-0 lg:min-w-0"
            onClick={remove}
            aria-label={`${t("cart.remove")} ${line.productName}`}
          >
            <Trash2 aria-hidden className="size-4" />
                      </Button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pt-1">
          <div className="flex flex-wrap items-center gap-3">
            <div role="group" aria-label={t("cart.qty.label")} className="flex items-center rounded-lg bg-surface p-0.5">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="min-h-11 min-w-11 rounded-md hover:bg-surface-lowest lg:size-8 lg:min-h-0 lg:min-w-0"
                aria-label={t("cart.qty.decrease")}
                disabled={line.outOfStock || line.quantity <= 1}
                onClick={() => setCartItemQuantity(line.variantId, line.quantity - 1, line.availableStock)}
              >
                <Minus aria-hidden className="size-4" />
              </Button>
              <Input
                type="number"
                inputMode="numeric"
                min={1}
                max={maxQty}
                value={draft}
                aria-label={t("cart.qty.label")}
                disabled={line.outOfStock}
                className="h-11 w-10 bg-transparent px-0 text-center tabular-nums [appearance:textfield] lg:h-8 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                onChange={(e) => {
                  const raw = e.target.value;
                  const parsed = Number.parseInt(raw, 10);
                  if (Number.isFinite(parsed) && parsed > line.availableStock) {
                    commit(String(line.availableStock));
                    return;
                  }
                  setDraft(raw);
                }}
                onBlur={(e) => commit(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commit(e.currentTarget.value);
                }}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="min-h-11 min-w-11 rounded-md hover:bg-surface-lowest lg:size-8 lg:min-h-0 lg:min-w-0"
                aria-label={t("cart.qty.increase")}
                disabled={line.outOfStock || line.atMaxStock || line.quantity >= line.availableStock}
                onClick={() => setCartItemQuantity(line.variantId, line.quantity + 1, line.availableStock)}
              >
                <Plus aria-hidden className="size-4" />
              </Button>
            </div>

            <div className="flex flex-wrap items-baseline gap-2">
              <span className="text-sm font-medium tabular-nums">
                {formatPKR(line.unitPrice)}
              </span>
              {line.onSale ? (
                <>
                  <span className="text-xs text-muted-foreground line-through tabular-nums">
                    {formatPKR(line.listPrice)}
                  </span>
                </>
              ) : null}
            </div>
          </div>

          <span className="text-base font-semibold tabular-nums" data-testid="cart-line-total">
            {formatPKR(line.lineTotal)}
          </span>
        </div>
      </div>
    </article>
  );
}

function SummaryRow({
  label,
  children,
  testId,
  valueClassName,
}: {
  label: string;
  children: React.ReactNode;
  testId?: string;
  valueClassName?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={cn("font-medium tabular-nums", valueClassName)} data-testid={testId}>
        {children}
      </dd>
    </div>
  );
}

function OrderSummary({
  quote,
  refreshing,
  activeCoupon,
  onApplyCoupon,
  onRemoveCoupon,
}: {
  quote: CartQuoteResult;
  refreshing: boolean;
  activeCoupon: string | null;
  onApplyCoupon: (code: string) => void;
  onRemoveCoupon: () => void;
}) {
  const { delivery } = quote;
  const hasOos = quote.lines.some((l) => l.outOfStock);
  const [couponInput, setCouponInput] = React.useState("");

  React.useEffect(() => {
    if (quote.appliedCoupon) {
      setCouponInput("");
    }
  }, [quote.appliedCoupon]);

  const handleCouponSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (refreshing || !couponInput.trim()) return;
    onApplyCoupon(couponInput);
  };

  return (
    <aside
      aria-label={t("cart.summary.heading")}
      aria-busy={refreshing}
      className="flex h-fit flex-col gap-6 rounded-xl bg-card p-5 shadow-card sm:p-6 lg:sticky lg:top-40 lg:col-span-4"
    >
      <h2 className="font-heading text-lg font-semibold tracking-tight">{t("cart.summary.heading")}</h2>

      <form onSubmit={handleCouponSubmit} className="flex flex-col gap-2.5">
        <label htmlFor="cart-coupon-input" className="text-xs font-medium tracking-wider text-muted-foreground uppercase">
          {t("cart.coupon.label")}
        </label>
        <div className="flex gap-2">
          <Input
            id="cart-coupon-input"
            data-testid="coupon-input"
            value={couponInput}
            onChange={(e) => setCouponInput(e.target.value)}
            placeholder={t("cart.coupon.placeholder")}
            maxLength={64}
            className="min-h-11 flex-1 uppercase placeholder:normal-case lg:h-10 lg:min-h-0"
          />
          <Button
            type="submit"
            variant="secondary"
            data-testid="coupon-apply"
            disabled={refreshing || couponInput.trim().length === 0}
            className="min-h-11 shrink-0 px-4 lg:h-10 lg:min-h-0"
          >
            {refreshing && activeCoupon ? t("cart.coupon.applying") : t("cart.coupon.apply")}
          </Button>
        </div>

        {quote.appliedCoupon ? (
          <div
            data-testid="coupon-pill"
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
              data-testid="coupon-remove"
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-brand-soft-foreground transition-colors hover:bg-brand/15 hover:text-foreground lg:size-6 lg:min-h-0 lg:min-w-0"
            >
              <X aria-hidden className="size-3.5" />
            </button>
          </div>
        ) : null}

        {quote.couponError ? (
          <p role="alert" data-testid="coupon-error" className="text-xs font-medium text-destructive">
            {quote.couponError}
          </p>
        ) : null}
      </form>

      <div className="flex flex-col gap-3 rounded-xl bg-surface p-4">
        <dl className="flex flex-col gap-2.5">
          <SummaryRow label={t("cart.summary.subtotal")} testId="cart-subtotal">
            {formatPKR(quote.subtotal)}
          </SummaryRow>
          {quote.discountTotal > 0 ? (
            <SummaryRow
              label={
                quote.appliedCoupon
                  ? `${t("cart.summary.discount")} (${quote.appliedCoupon.code})`
                  : t("cart.summary.discount")
              }
              testId="cart-discount"
              valueClassName="text-brand"
            >
              -{formatPKR(quote.discountTotal)}
            </SummaryRow>
          ) : null}
          <SummaryRow label={t("cart.summary.delivery")} testId="cart-delivery">
            {delivery.isFree ? (
              <span className="text-success">{t("cart.summary.deliveryFree")}</span>
            ) : delivery.pendingCity ? (
              <span className="text-muted-foreground">{delivery.label}</span>
            ) : (
              formatPKR(delivery.fee)
            )}
          </SummaryRow>
          {!quote.pricesIncludeTax && quote.taxTotal > 0 ? (
            <SummaryRow label={t("cart.summary.gst")}>{formatPKR(quote.taxTotal)}</SummaryRow>
          ) : null}
        </dl>

        <div className="flex items-baseline justify-between gap-3 pt-2">
          <div>
            <span className="font-semibold">{t("cart.summary.total")}</span>
            {quote.pricesIncludeTax ? (
              <p className="text-[11px] text-muted-foreground">
                {quote.taxTotal > 0
                  ? t("cart.summary.includesGst", { amount: formatPKR(quote.taxTotal) })
                  : t("cart.summary.pricesIncludeGst")}
              </p>
            ) : null}
            {delivery.pendingCity ? (
              <p className="text-[11px] text-muted-foreground">{t("cart.summary.plusDelivery")}</p>
            ) : null}
          </div>
          <span className="font-heading text-xl font-bold tabular-nums" data-testid="cart-total">
            {formatPKR(quote.grandTotal)}
          </span>
        </div>
      </div>

      <ul className="flex flex-col gap-2 rounded-lg bg-muted/60 px-3.5 py-3 text-xs text-muted-foreground">
        {quote.openParcelText ? (
          <li className="flex items-start gap-2">
            <PackageCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-brand" />
            <span>{quote.openParcelText}</span>
          </li>
        ) : null}
        <li className="flex items-start gap-2">
          <Banknote aria-hidden className="mt-0.5 size-4 shrink-0 text-brand" />
          <span>{quote.hasCodDisabledItem ? t("cart.summary.codDisabledNotice") : t("cart.summary.codAvailable")}</span>
        </li>
      </ul>

      <div className="flex flex-col gap-2.5">
        {quote.canCheckout && !refreshing ? (
          <Button size="lg" asChild className="min-h-11 w-full">
            <Link href={routes.checkout}>
              {t("cart.summary.checkout")}
              <ArrowRight aria-hidden className="size-4" />
            </Link>
          </Button>
        ) : (
          <Button type="button" size="lg" className="min-h-11 w-full" disabled>
            {t("cart.summary.checkout")}
          </Button>
        )}
        {!quote.canCheckout && hasOos ? (
          <p className="text-xs text-destructive">{t("cart.summary.removeOosToCheckout")}</p>
        ) : null}
        <Button variant="ghost" asChild className="min-h-11 w-full text-brand hover:text-brand">
          <Link href="/">{t("cart.summary.continueShopping")}</Link>
        </Button>
      </div>
    </aside>
  );
}

function EmptyCart({ popularProducts }: { popularProducts: StorefrontProductCard[] }) {
  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-col items-center gap-3 rounded-xl bg-surface px-6 py-12 text-center">
        <span className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <ShoppingBag aria-hidden className="size-6" />
        </span>
        <h2 className="font-heading text-lg font-semibold">{t("cart.empty.title")}</h2>
        <p className="max-w-sm text-sm text-muted-foreground">{t("cart.empty.body")}</p>
        <Button asChild className="mt-2 min-h-11">
          <Link href="/">{t("cart.empty.cta")}</Link>
        </Button>
      </div>
      {popularProducts.length > 0 ? (
        <section className="flex flex-col gap-4">
          <h2 className="font-heading text-xl font-semibold">{t("cart.popular.heading")}</h2>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {popularProducts.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

function QuoteError({ onRetry, compact = false }: { onRetry: () => void; compact?: boolean }) {
  return (
    <div
      role="alert"
      className={`flex flex-wrap items-center justify-between gap-3 rounded-xl bg-destructive-soft text-destructive-soft-foreground ${compact ? "p-3" : "p-5"}`}
    >
      <p className="text-sm font-medium">{t("cart.error.title")}</p>
      <Button type="button" variant="outline" className="min-h-11 lg:h-9 lg:min-h-0" onClick={onRetry}>
        {t("cart.error.retry")}
      </Button>
    </div>
  );
}

export function CartSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:gap-10">
      <div className="flex flex-col gap-4 lg:col-span-8" aria-hidden>
        <Skeleton className="h-20 w-full rounded-xl" />
        {[0, 1].map((i) => (
          <div key={i} className="flex gap-4 rounded-xl bg-card shadow-card p-4 sm:gap-6 sm:p-5">
            <Skeleton className="aspect-square w-24 shrink-0 rounded-xl sm:w-28" />
            <div className="flex flex-1 flex-col gap-2">
              <Skeleton className="h-5 w-3/4" />
              <Skeleton className="h-4 w-1/3" />
              <Skeleton className="h-4 w-20" />
              <div className="mt-auto flex items-center justify-between pt-2">
                <Skeleton className="h-11 w-36 lg:h-9" />
                <Skeleton className="h-5 w-20" />
              </div>
            </div>
          </div>
        ))}
      </div>
      <div className="flex h-fit flex-col gap-4 rounded-xl bg-card shadow-card p-5 sm:p-6 lg:col-span-4" aria-hidden>
        <Skeleton className="h-5 w-32" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-28 w-full rounded-xl" />
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-11 w-full" />
      </div>
    </div>
  );
}

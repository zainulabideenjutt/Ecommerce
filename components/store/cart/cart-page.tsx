"use client";

import * as React from "react";
import Link from "next/link";
import Banknote from "lucide-react/icons/banknote";
import Minus from "lucide-react/icons/minus";
import Package from "lucide-react/icons/package";
import PackageCheck from "lucide-react/icons/package-check";
import Plus from "lucide-react/icons/plus";
import ShoppingBag from "lucide-react/icons/shopping-bag";
import Trash2 from "lucide-react/icons/trash-2";
import TriangleAlert from "lucide-react/icons/triangle-alert";
import X from "lucide-react/icons/x";
import { toast } from "sonner";
import { reconcileCartWithQuote, removeCartItem, setCartItemQuantity, useCartItems } from "@/client/cart-store";
import { routes } from "@/components/store/links";
import { ProductCard } from "@/components/store/product-card";
import { Badge } from "@/components/ui/badge";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { t } from "@/i18n";
import type { CartQuoteLine, CartQuoteResult, CartQuoteWarning } from "@/shared/cart";
import { formatPKR } from "@/shared/money";
import type { StorefrontProductCard } from "@/shared/storefront";

// FR-5.1, FR-5.2, FR-5.4, FR-S.3, NFR-15: the bag is stored in the browser, but every price,
// stock cap and total shown here comes from the server quote. The client never computes totals.

type QuoteState =
  | { status: "idle" }
  | { status: "loading"; data: CartQuoteResult | null }
  | { status: "ready"; data: CartQuoteResult }
  | { status: "error"; data: CartQuoteResult | null };

const warningKey = (w: CartQuoteWarning) => `${w.code}:${w.variantId}`;

async function fetchQuote(items: { variantId: number; quantity: number }[], signal: AbortSignal) {
  const res = await fetch("/api/cart/quote", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ items }),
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

  const itemsKey = items.map((i) => `${i.variantId}:${i.quantity}`).join(",");

  React.useEffect(() => {
    if (!isReady) return;
    if (items.length === 0) {
      setQuote({ status: "idle" });
      return;
    }
    const controller = new AbortController();
    setQuote((prev) => ({ status: "loading", data: "data" in prev ? prev.data : null }));
    fetchQuote(
      items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })),
      controller.signal,
    )
      .then((data) => {
        if (controller.signal.aborted) return;
        // Keep warnings visible after the bag is corrected, so the customer sees why it changed.
        if (data.warnings.length > 0) {
          setWarnings((prev) => {
            const map = new Map(prev.map((w) => [warningKey(w), w]));
            for (const w of data.warnings) map.set(warningKey(w), w);
            return [...map.values()];
          });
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
  }, [isReady, itemsKey, retryToken]);

  const data = "data" in quote ? quote.data : null;

  // Out-of-stock warnings only stay while the line is still out of stock and in the bag.
  const visibleWarnings = warnings.filter((w) => {
    if (w.code !== "OUT_OF_STOCK") return true;
    return data?.lines.some((l) => l.variantId === w.variantId && l.outOfStock) ?? false;
  });

  const isEmpty = isReady && items.length === 0;
  const showSkeleton = !isReady || (!data && quote.status !== "error" && !isEmpty);

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 sm:px-6 lg:py-8">
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink asChild>
              <Link href="/">{t("nav.home")}</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>{t("cart.title")}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h1 className="font-heading text-2xl font-semibold tracking-tight sm:text-3xl">{t("cart.heading")}</h1>
        {data && data.itemCount > 0 && !isEmpty ? (
          <p className="text-sm text-muted-foreground" data-testid="cart-item-count">
            {data.itemCount === 1 ? t("cart.itemCountOne") : t("cart.itemCountMany", { count: data.itemCount })}
          </p>
        ) : null}
      </div>

      {visibleWarnings.length > 0 ? (
        <CartWarnings warnings={visibleWarnings} onDismiss={() => setWarnings([])} />
      ) : null}

      {showSkeleton ? (
        <CartSkeleton />
      ) : isEmpty ? (
        <EmptyCart popularProducts={popularProducts} />
      ) : quote.status === "error" && !data ? (
        <QuoteError onRetry={() => setRetryToken((n) => n + 1)} />
      ) : data ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-8 xl:grid-cols-[minmax(0,1fr)_24rem]">
          <section aria-label={t("cart.heading")} className="flex min-w-0 flex-col gap-3">
            {quote.status === "error" ? <QuoteError onRetry={() => setRetryToken((n) => n + 1)} compact /> : null}
            <ul className="flex flex-col gap-3">
              {data.lines.map((line) => (
                <li key={line.variantId}>
                  <CartLineRow line={line} />
                </li>
              ))}
            </ul>
          </section>
          <OrderSummary quote={data} refreshing={quote.status === "loading"} />
        </div>
      ) : null}
    </div>
  );
}

function CartWarnings({ warnings, onDismiss }: { warnings: CartQuoteWarning[]; onDismiss: () => void }) {
  return (
    <div
      role="status"
      data-testid="cart-warnings"
      className="flex items-start gap-3 rounded-xl border border-warning/40 bg-warning-soft p-4 text-warning-soft-foreground"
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
        className="-m-2 size-11 shrink-0 text-warning-soft-foreground hover:bg-warning/10 lg:size-9"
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
      className="flex gap-3 rounded-xl border bg-card p-3 sm:gap-4 sm:p-4"
    >
      <Link
        href={href}
        className="aspect-[4/5] w-20 shrink-0 overflow-hidden rounded-lg bg-muted sm:w-24"
        tabIndex={-1}
        aria-hidden
      >
        {line.image ? (
          <img
            src={line.image.src}
            srcSet={line.image.srcSet}
            sizes="96px"
            alt=""
            width={line.image.width ?? undefined}
            height={line.image.height ?? undefined}
            className="size-full object-cover"
          />
        ) : (
          <span className="flex size-full items-center justify-center text-muted-foreground">
            <Package aria-hidden className="size-6" />
          </span>
        )}
      </Link>

      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <Link href={href} className="line-clamp-2 font-medium text-foreground hover:text-primary">
            {line.productName}
          </Link>
          {line.variantLabel ? <p className="text-sm text-muted-foreground">{line.variantLabel}</p> : null}
          <p className="font-mono text-xs text-muted-foreground">{line.sku}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium tabular-nums">{formatPKR(line.unitPrice)}</span>
          {line.onSale ? (
            <>
              <span className="text-sm text-muted-foreground line-through tabular-nums">
                {formatPKR(line.listPrice)}
              </span>
              {line.discountPercent > 0 ? <Badge variant="sale">-{line.discountPercent}%</Badge> : null}
            </>
          ) : null}
        </div>

        {line.outOfStock ? (
          <Badge variant="destructive" className="w-fit">
            {t("cart.stock.outOfStock")}
          </Badge>
        ) : line.atMaxStock || line.lowStock ? (
          <p role="status" className="text-xs font-medium text-warning" data-testid="cart-line-only-left">
            {t("cart.stock.onlyLeft", { count: line.availableStock })}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 pt-1">
          <div role="group" aria-label={t("cart.qty.label")} className="flex items-center gap-1">
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-11 lg:size-9"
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
              className="h-11 w-14 px-1 text-center tabular-nums lg:h-9"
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
              variant="outline"
              size="icon"
              className="size-11 lg:size-9"
              aria-label={t("cart.qty.increase")}
              disabled={line.outOfStock || line.atMaxStock || line.quantity >= line.availableStock}
              onClick={() => setCartItemQuantity(line.variantId, line.quantity + 1, line.availableStock)}
            >
              <Plus aria-hidden className="size-4" />
            </Button>
          </div>

          <div className="flex items-center gap-1">
            <span className="font-semibold tabular-nums" data-testid="cart-line-total">
              {formatPKR(line.lineTotal)}
            </span>
            <Button
              type="button"
              variant="ghost"
              className="h-11 gap-1.5 px-2 text-muted-foreground hover:text-destructive lg:h-9"
              onClick={remove}
              aria-label={`${t("cart.remove")} ${line.productName}`}
            >
              <Trash2 aria-hidden className="size-4" />
              <span className="hidden sm:inline">{t("cart.remove")}</span>
            </Button>
          </div>
        </div>
      </div>
    </article>
  );
}

function SummaryRow({ label, children, testId }: { label: string; children: React.ReactNode; testId?: string }) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium tabular-nums" data-testid={testId}>
        {children}
      </dd>
    </div>
  );
}

function OrderSummary({ quote, refreshing }: { quote: CartQuoteResult; refreshing: boolean }) {
  const { delivery } = quote;
  const hasOos = quote.lines.some((l) => l.outOfStock);
  return (
    <aside
      aria-label={t("cart.summary.heading")}
      aria-busy={refreshing}
      className="flex h-fit flex-col gap-4 rounded-xl border bg-card p-5 lg:sticky lg:top-28"
    >
      <h2 className="font-heading text-lg font-semibold">{t("cart.summary.heading")}</h2>
      <dl className="flex flex-col gap-2.5">
        <SummaryRow label={t("cart.summary.subtotal")} testId="cart-subtotal">
          {formatPKR(quote.subtotal)}
        </SummaryRow>
        {quote.discountTotal > 0 ? (
          <SummaryRow label={t("cart.summary.discount")}>-{formatPKR(quote.discountTotal)}</SummaryRow>
        ) : null}
        <SummaryRow label={t("cart.summary.delivery")} testId="cart-delivery">
          {delivery.isFree ? (
            <span className="text-success">{t("cart.summary.deliveryFree")}</span>
          ) : delivery.pendingCity ? (
            <span className="text-muted-foreground">{t("cart.summary.deliveryAtCheckout")}</span>
          ) : (
            formatPKR(delivery.fee)
          )}
        </SummaryRow>
        {!quote.pricesIncludeTax && quote.taxTotal > 0 ? (
          <SummaryRow label={t("cart.summary.gst")}>{formatPKR(quote.taxTotal)}</SummaryRow>
        ) : null}
      </dl>

      {delivery.chargeEnabled && delivery.freeAboveEnabled && delivery.freeDeliveryRemaining !== null ? (
        delivery.freeDeliveryRemaining > 0 ? (
          <p className="rounded-lg bg-info-soft px-3 py-2 text-sm text-info-soft-foreground">
            {t("cart.summary.freeDeliveryRemaining", { amount: formatPKR(delivery.freeDeliveryRemaining) })}
          </p>
        ) : (
          <p className="rounded-lg bg-success-soft px-3 py-2 text-sm text-success-soft-foreground">
            {t("cart.summary.freeDeliveryUnlocked")}
          </p>
        )
      ) : null}

      <Separator />

      <div className="flex items-baseline justify-between gap-3">
        <span className="font-semibold">{t("cart.summary.total")}</span>
        <span className="text-lg font-semibold tabular-nums" data-testid="cart-total">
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

      <div className="flex flex-col gap-2">
        {quote.canCheckout && !refreshing ? (
          <Button size="lg" asChild className="h-11 w-full">
            <Link href={routes.checkout}>{t("cart.summary.checkout")}</Link>
          </Button>
        ) : (
          <Button type="button" size="lg" className="h-11 w-full" disabled>
            {t("cart.summary.checkout")}
          </Button>
        )}
        {!quote.canCheckout && hasOos ? (
          <p className="text-xs text-destructive">{t("cart.summary.removeOosToCheckout")}</p>
        ) : null}
        <Button variant="outline" asChild className="h-11 w-full">
          <Link href="/">{t("cart.summary.continueShopping")}</Link>
        </Button>
      </div>

      <ul className="flex flex-col gap-2 border-t pt-4 text-sm text-muted-foreground">
        <li className="flex items-start gap-2">
          <PackageCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
          <span>{quote.openParcelText}</span>
        </li>
        <li className="flex items-start gap-2">
          <Banknote aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
          <span>{quote.hasCodDisabledItem ? t("cart.summary.codDisabledNotice") : t("cart.summary.codAvailable")}</span>
        </li>
      </ul>
    </aside>
  );
}

function EmptyCart({ popularProducts }: { popularProducts: StorefrontProductCard[] }) {
  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-12 text-center">
        <span className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <ShoppingBag aria-hidden className="size-6" />
        </span>
        <h2 className="font-heading text-lg font-semibold">{t("cart.empty.title")}</h2>
        <p className="max-w-sm text-sm text-muted-foreground">{t("cart.empty.body")}</p>
        <Button asChild className="mt-2 h-11">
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
      className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive-soft text-destructive-soft-foreground ${compact ? "p-3" : "p-5"}`}
    >
      <p className="text-sm font-medium">{t("cart.error.title")}</p>
      <Button type="button" variant="outline" className="h-11 lg:h-9" onClick={onRetry}>
        {t("cart.error.retry")}
      </Button>
    </div>
  );
}

export function CartSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-8 xl:grid-cols-[minmax(0,1fr)_24rem]">
      <div className="flex flex-col gap-3" aria-hidden>
        {[0, 1].map((i) => (
          <div key={i} className="flex gap-3 rounded-xl border bg-card p-3 sm:gap-4 sm:p-4">
            <Skeleton className="aspect-[4/5] w-20 shrink-0 rounded-lg sm:w-24" />
            <div className="flex flex-1 flex-col gap-2">
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-3 w-1/3" />
              <Skeleton className="h-4 w-20" />
              <div className="flex items-center justify-between pt-2">
                <Skeleton className="h-11 w-36 lg:h-9" />
                <Skeleton className="h-5 w-16" />
              </div>
            </div>
          </div>
        ))}
      </div>
      <div className="flex h-fit flex-col gap-3 rounded-xl border bg-card p-5" aria-hidden>
        <Skeleton className="h-5 w-32" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-px w-full" />
        <Skeleton className="h-6 w-full" />
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-11 w-full" />
      </div>
    </div>
  );
}

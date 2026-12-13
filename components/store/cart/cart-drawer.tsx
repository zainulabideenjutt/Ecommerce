"use client";

import * as React from "react";
import Link from "next/link";
import ArrowRight from "lucide-react/icons/arrow-right";
import CircleCheck from "lucide-react/icons/circle-check";
import Minus from "lucide-react/icons/minus";
import Package from "lucide-react/icons/package";
import Plus from "lucide-react/icons/plus";
import ShoppingBag from "lucide-react/icons/shopping-bag";
import Trash2 from "lucide-react/icons/trash-2";
import TriangleAlert from "lucide-react/icons/triangle-alert";
import Truck from "lucide-react/icons/truck";
import X from "lucide-react/icons/x";
import { toast } from "sonner";
import { closeCartDrawer, openCartDrawer, setCartDrawerOpen, useCartDrawer } from "@/client/cart-drawer";
import { useCloseOnBack } from "@/client/use-close-on-back";
import {
  reconcileCartWithQuote,
  removeCartItem,
  setCartItemQuantity,
  useCartCount,
  useCartItems,
} from "@/client/cart-store";
import { routes } from "@/components/store/links";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import type { CartQuoteDelivery, CartQuoteLine, CartQuoteResult } from "@/shared/cart";
import { formatPKR } from "@/shared/money";

export { openCartDrawer };

// Stitch C7 slide-out bag drawer. Prices, stock caps, free-delivery remaining
// and totals come exclusively from POST /api/cart/quote (NFR-15).

type QuoteState =
  | { status: "idle" }
  | { status: "loading"; data: CartQuoteResult | null }
  | { status: "ready"; data: CartQuoteResult }
  | { status: "error"; data: CartQuoteResult | null };

const HIGHLIGHT_MS = 1200;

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

export function CartDrawer() {
  const { open, highlightVariantId } = useCartDrawer();
  const { items, isReady } = useCartItems();
  const { count } = useCartCount();
  const [quote, setQuote] = React.useState<QuoteState>({ status: "idle" });
  const [retryToken, setRetryToken] = React.useState(0);
  const [flashingVariantId, setFlashingVariantId] = React.useState<number | null>(null);

  const itemsKey = items.map((i) => `${i.variantId}:${i.quantity}`).join(",");

  React.useEffect(() => {
    if (!open || highlightVariantId === null) {
      setFlashingVariantId(null);
      return;
    }
    setFlashingVariantId(highlightVariantId);
    const timer = window.setTimeout(() => setFlashingVariantId(null), HIGHLIGHT_MS);
    return () => window.clearTimeout(timer);
  }, [open, highlightVariantId, itemsKey]);

  React.useEffect(() => {
    if (!open || !isReady) return;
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
        setQuote({ status: "ready", data });
        reconcileCartWithQuote(data);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) return;
        setQuote((prev) => ({ status: "error", data: "data" in prev ? prev.data : null }));
      });
    return () => controller.abort();
    // itemsKey captures every change to items that affects the server quote.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, isReady, itemsKey, retryToken]);

  useCloseOnBack(open, closeCartDrawer);

  const data = "data" in quote ? quote.data : null;
  const isEmpty = isReady && items.length === 0;
  const showSkeleton = open && (!isReady || (!data && quote.status !== "error" && !isEmpty));
  const displayCount = isEmpty ? 0 : (data?.itemCount ?? count);
  const hasOos = data?.lines.some((l) => l.outOfStock) ?? false;

  return (
    <Sheet open={open} onOpenChange={setCartDrawerOpen}>
      <SheetContent
        side="right"
        showCloseButton={false}
        data-testid="cart-drawer"
        onInteractOutside={keepOpenForTabBar}
        className="flex h-full w-full flex-col gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-[420px] max-lg:data-[side=right]:bottom-(--tab-bar-height) max-lg:data-[side=right]:h-auto"
      >
        <SheetHeader className="flex flex-row items-center justify-between gap-2 px-6 py-5">
          <div className="min-w-0">
            <SheetTitle data-testid="cart-drawer-title" className="font-heading text-lg font-semibold">
              {t("cartDrawer.title", { count: displayCount })}
            </SheetTitle>
            <SheetDescription className="sr-only">{t("cartDrawer.description")}</SheetDescription>
          </div>
          <SheetClose asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="-me-2 size-11 shrink-0 lg:size-9"
              aria-label={t("cartDrawer.close")}
            >
              <X aria-hidden className="size-4" />
            </Button>
          </SheetClose>
        </SheetHeader>

        {!isEmpty && data ? <FreeDeliveryProgress delivery={data.delivery} /> : null}

        <div className="flex-1 overflow-y-auto px-6 py-5">
          {showSkeleton ? (
            <DrawerSkeleton />
          ) : isEmpty ? (
            <EmptyDrawer />
          ) : quote.status === "error" && !data ? (
            <DrawerError onRetry={() => setRetryToken((n) => n + 1)} />
          ) : data ? (
            <div className="flex flex-col gap-4">
              {quote.status === "error" ? (
                <DrawerError onRetry={() => setRetryToken((n) => n + 1)} compact />
              ) : null}
              <ul aria-label={t("cartDrawer.lines")} className="flex flex-col gap-2">
                {data.lines.map((line) => (
                  <li key={line.variantId} className="py-4 first:pt-0 last:pb-0">
                    <DrawerLineRow
                      line={line}
                      highlighted={flashingVariantId === line.variantId}
                    />
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>

        {!isEmpty && data ? (
          <SheetFooter
            aria-busy={quote.status === "loading"}
            className="gap-3 bg-surface px-6 py-5"
          >
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-sm font-medium text-muted-foreground">{t("cartDrawer.subtotal")}</span>
              <span
                className="text-lg font-bold text-foreground tabular-nums"
                data-testid="cart-drawer-subtotal"
              >
                {formatPKR(data.subtotal)}
              </span>
            </div>
            <p className="-mt-2 text-xs text-muted-foreground">{t("cartDrawer.atCheckout")}</p>

            {!data.canCheckout && hasOos ? (
              <p className="text-xs text-destructive">{t("cart.summary.removeOosToCheckout")}</p>
            ) : null}

            <div className="flex flex-col gap-2">
              {data.canCheckout && quote.status !== "loading" ? (
                <Button size="lg" asChild className="min-h-11 w-full">
                  <Link href={routes.checkout} onClick={() => closeCartDrawer()}>
                    {t("cart.summary.checkout")}
                    <ArrowRight aria-hidden className="size-4" />
                  </Link>
                </Button>
              ) : (
                <Button type="button" size="lg" className="min-h-11 w-full" disabled>
                  {t("cart.summary.checkout")}
                </Button>
              )}

              <Button variant="ghost" asChild className="min-h-11 w-full bg-surface-lowest hover:bg-surface-high">
                <Link href={routes.cart} onClick={() => closeCartDrawer()}>
                  {t("cartDrawer.viewBag")}
                </Link>
              </Button>
            </div>
          </SheetFooter>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

// On phones and tablets the drawer ends above the tab bar, which stays usable (see BottomNav): its
// taps switch tabs or close the bag themselves, so they must not also count as "tap outside".
function keepOpenForTabBar(event: Event) {
  if ((event.target as Element | null)?.closest?.("[data-bottom-nav]")) event.preventDefault();
}

function FreeDeliveryProgress({ delivery }: { delivery: CartQuoteDelivery }) {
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
  const percent = !delivery.chargeEnabled
    ? 100
    : unlocked
      ? 100
      : Math.max(
          0,
          Math.min(
            100,
            Math.round(
              (((delivery.freeAboveAmount ?? 0) - (delivery.freeDeliveryRemaining ?? 0)) /
                (delivery.freeAboveAmount ?? 1)) *
                100,
            ),
          ),
        );

  const label = !delivery.chargeEnabled
    ? delivery.message
    : unlocked
      ? t("cartDrawer.freeDeliveryUnlocked")
      : t("cartDrawer.freeDeliveryRemaining", { amount: formatPKR(delivery.freeDeliveryRemaining ?? 0) });

  return (
    <div
      data-testid="cart-drawer-free-delivery"
      className={cn(
        "flex flex-col gap-2 px-6 py-3.5",
        unlocked ? "bg-brand-soft text-brand-soft-foreground" : "bg-surface text-foreground",
      )}
    >
      <div className="flex items-center justify-between gap-2 text-xs font-medium">
        <span className="flex min-w-0 items-center gap-1.5">
          {unlocked ? (
            <CircleCheck aria-hidden className="size-4 shrink-0 text-brand" />
          ) : (
            <Truck aria-hidden className="size-4 shrink-0 text-brand" />
          )}
          <span className="truncate">{label}</span>
        </span>
        <span className="shrink-0 font-semibold tabular-nums">{percent}%</span>
      </div>
      <div
        role="progressbar"
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label}
        className="h-1.5 w-full overflow-hidden rounded-full bg-surface-lowest"
      >
        <div
          className="h-full w-full origin-left rounded-full bg-brand transition-transform duration-300 ease-out motion-reduce:transition-none"
          style={{ transform: `scaleX(${percent / 100})` }}
        />
      </div>
    </div>
  );
}

function DrawerLineRow({ line, highlighted }: { line: CartQuoteLine; highlighted: boolean }) {
  const href = `/${line.categorySlug}/${line.productSlug}`;

  const remove = () => {
    removeCartItem(line.variantId);
    toast.success(t("cart.removed", { name: line.productName }));
  };

  return (
    <article
      data-testid="cart-drawer-line"
      data-variant-id={line.variantId}
      data-highlighted={highlighted || undefined}
      className={cn(
        "flex items-start gap-4 rounded-xl p-1.5 transition-colors duration-300",
        highlighted && "bg-brand-soft",
      )}
    >
      <Link
        href={href}
        onClick={() => closeCartDrawer()}
        tabIndex={-1}
        aria-hidden
        className="aspect-square w-20 shrink-0 overflow-hidden rounded-xl bg-surface-mid"
      >
        {line.image ? (
          <img
            src={line.image.src}
            srcSet={line.image.srcSet}
            sizes="80px"
            alt=""
            width={line.image.width ?? 80}
            height={line.image.height ?? 80}
            className="size-full object-cover"
          />
        ) : (
          <span className="flex size-full items-center justify-center text-muted-foreground">
            <Package aria-hidden className="size-5" />
          </span>
        )}
      </Link>

      <div className="flex min-w-0 flex-1 flex-col gap-1.5 self-stretch">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <Link
              href={href}
              onClick={() => closeCartDrawer()}
              className="line-clamp-2 text-sm leading-snug font-semibold text-foreground hover:text-brand"
            >
              {line.productName}
            </Link>
            {line.variantLabel ? (
              <p className="mt-0.5 truncate text-xs text-muted-foreground">{line.variantLabel}</p>
            ) : null}
          </div>

          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="-me-2 -mt-1.5 min-h-11 min-w-11 shrink-0 text-muted-foreground hover:text-destructive lg:size-8 lg:min-h-0 lg:min-w-0"
            aria-label={`${t("cart.remove")} ${line.productName}`}
            onClick={remove}
          >
            <Trash2 aria-hidden className="size-4" />
          </Button>
        </div>

        <div className="flex flex-wrap items-baseline gap-1.5 tabular-nums">
          <span className={cn("text-sm font-medium", line.onSale ? "text-sale" : "text-foreground")}>
            {formatPKR(line.unitPrice)}
          </span>
          {line.onSale ? (
            <s className="text-xs text-muted-foreground">{formatPKR(line.listPrice)}</s>
          ) : null}
        </div>

        {line.outOfStock ? (
          <Badge variant="destructive" className="w-fit">
            {t("cart.stock.outOfStock")}
          </Badge>
        ) : line.atMaxStock || line.lowStock ? (
          <p role="status" className="text-xs font-medium text-warning">
            {t("cart.stock.onlyLeft", { count: line.availableStock })}
          </p>
        ) : null}

        <div className="mt-auto flex items-center justify-between gap-2 pt-1.5">
          <div
            role="group"
            aria-label={t("cart.qty.label")}
            className="inline-flex items-center gap-0.5 rounded-lg bg-surface p-0.5"
          >
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="min-h-11 min-w-11 rounded-md lg:size-7 lg:min-h-0 lg:min-w-0"
              aria-label={t("cart.qty.decrease")}
              disabled={line.outOfStock || line.quantity <= 1}
              onClick={() => setCartItemQuantity(line.variantId, line.quantity - 1, line.availableStock)}
            >
              <Minus aria-hidden className="size-3.5" />
            </Button>
            <span
              className="min-w-7 text-center text-xs font-medium tabular-nums"
              data-testid="cart-drawer-line-qty"
            >
              {line.quantity}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="min-h-11 min-w-11 rounded-md lg:size-7 lg:min-h-0 lg:min-w-0"
              aria-label={t("cart.qty.increase")}
              disabled={line.outOfStock || line.atMaxStock || line.quantity >= line.availableStock}
              onClick={() => setCartItemQuantity(line.variantId, line.quantity + 1, line.availableStock)}
            >
              <Plus aria-hidden className="size-3.5" />
            </Button>
          </div>

          <span className="text-sm font-semibold tabular-nums" data-testid="cart-drawer-line-total">
            {formatPKR(line.lineTotal)}
          </span>
        </div>
      </div>
    </article>
  );
}

function EmptyDrawer() {
  return (
    <div
      data-testid="cart-drawer-empty"
      className="flex h-full flex-col items-center justify-center gap-3 px-4 py-12 text-center"
    >
      <span className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <ShoppingBag aria-hidden className="size-6" />
      </span>
      <p className="font-heading text-base font-semibold text-foreground">{t("cartDrawer.empty.title")}</p>
      <p className="max-w-xs text-sm text-muted-foreground">{t("cartDrawer.empty.body")}</p>
      <Button type="button" className="mt-2 min-h-11" onClick={() => closeCartDrawer()}>
        {t("cartDrawer.empty.cta")}
      </Button>
    </div>
  );
}

function DrawerError({ onRetry, compact = false }: { onRetry: () => void; compact?: boolean }) {
  return (
    <div
      role="alert"
      className={cn(
        "flex items-center justify-between gap-3 rounded-xl bg-destructive-soft p-3 text-destructive-soft-foreground",
        !compact && "flex-col py-8 text-center",
      )}
    >
      <div className="flex items-center gap-2 text-sm">
        <TriangleAlert aria-hidden className="size-4 shrink-0" />
        <span>{t("cart.error.title")}</span>
      </div>
      <Button type="button" variant="outline" size="sm" className="min-h-11 lg:h-9 lg:min-h-0" onClick={onRetry}>
        {t("cart.error.retry")}
      </Button>
    </div>
  );
}

function DrawerSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      {Array.from({ length: 3 }).map((_, i) => (
        <div key={i} className="flex gap-4">
          <Skeleton className="aspect-square w-20 shrink-0 rounded-xl" />
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-3.5 w-1/3" />
            <Skeleton className="mt-auto h-8 w-28" />
          </div>
        </div>
      ))}
    </div>
  );
}

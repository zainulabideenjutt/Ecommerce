"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import ArrowRight from "lucide-react/icons/arrow-right";
import Plus from "lucide-react/icons/plus";
import ShoppingBag from "lucide-react/icons/shopping-bag";
import X from "lucide-react/icons/x";
import { trackWhatsAppContact } from "@/client/analytics";
import { openCartDrawer } from "@/client/cart-drawer";
import { addCartItemLazy } from "@/client/cart-facade";
import { showToast } from "@/client/toast";
import { useStoreWhatsApp } from "@/components/store/whatsapp-context";
import { WhatsAppIcon } from "@/components/store/whatsapp-icon";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n/store";
import { cn } from "@/lib/utils";
import type { AnalyticsItem } from "@/shared/analytics";
import { formatPKR } from "@/shared/money";
import type { StorefrontQuickAdd } from "@/shared/storefront";
import { buildWhatsAppChatUrl, formatWhatsAppProductMessage } from "@/shared/whatsapp-url";

const LazyProductQuickView = React.lazy(() =>
  import("@/components/store/product-quick-view").then((m) => ({ default: m.ProductQuickView })),
);

// Spec v2 quick add. Mouse/trackpad (pointer: fine): a frosted action dock slides up while the
// card is hovered. Touch and keyboard: the "+" button toggles the same dock; tapping outside
// closes it. Products with 2+ options open Quick View instead of leaving the page.
// The cart re-prices and re-checks stock on the server (NFR-15); stock here only caps the bag.

export function ProductCardQuickAdd({
  productName,
  slug,
  productHref,
  quickAdd,
  whatsappUrl = null,
  whatsappProductMessage,
  track,
}: {
  productName: string;
  slug: string;
  productHref?: string;
  quickAdd: StorefrontQuickAdd;
  whatsappUrl?: string | null;
  whatsappProductMessage?: string;
  /** Display data for the add-to-cart analytics event (NFR-11). */
  track?: Omit<AnalyticsItem, "quantity">;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [quickViewOpen, setQuickViewOpen] = React.useState(false);
  const [quickViewMounted, setQuickViewMounted] = React.useState(false);
  const [productUrl, setProductUrl] = React.useState(productHref ?? "");
  const rootRef = React.useRef<HTMLDivElement>(null);
  const waCtx = useStoreWhatsApp();
  const effectiveWhatsappUrl = whatsappUrl ?? waCtx.whatsappUrl;
  const effectiveWhatsappTemplate = whatsappProductMessage ?? waCtx.productMessage;

  React.useEffect(() => {
    if (typeof window !== "undefined" && productHref) {
      setProductUrl(`${window.location.origin}${productHref}`);
    }
  }, [productHref]);

  React.useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const add = async (variantId: number, stock: number) => {
    const label = quickAdd.kind === "options" ? quickAdd.options.find((o) => o.variantId === variantId)?.label : undefined;
    const result = await addCartItemLazy(variantId, 1, stock, track ? { ...track, variant: label } : undefined);
    setOpen(false);
    if (result.addedQuantity === 0) {
      showToast.info(t("cart.toast.maxInBag", { count: stock }));
      return;
    }
    openCartDrawer({ highlightVariantId: variantId });
  };

  const buyNow = async (variantId: number, stock: number) => {
    await addCartItemLazy(variantId, 1, stock, track);
    setOpen(false);
    router.push("/checkout");
  };

  const showHeader = open || quickAdd.kind === "options";

  return (
    <div
      ref={rootRef}
      className="pointer-events-none absolute inset-x-0 top-0 z-10 aspect-square overflow-hidden rounded-xl"
    >
      {!open ? (
        <Button
          type="button"
          variant="secondary"
          size="icon"
          aria-label={t("card.quickAdd.open", { name: productName })}
          aria-expanded={false}
          className={cn(
            "pointer-events-auto absolute end-1 bottom-1 size-11 rounded-full bg-transparent p-0 hover:bg-transparent",
            "pointer-fine:pointer-events-none pointer-fine:opacity-0 pointer-fine:focus-visible:opacity-100",
          )}
          onClick={() => setOpen(true)}
        >
          {/* 36px visible circle inside a 44px hit area. */}
          <span className="flex size-9 items-center justify-center rounded-full bg-foreground text-background shadow-md transition-transform active:scale-95">
            <Plus aria-hidden className="size-4" />
          </span>
        </Button>
      ) : null}
      <div
        data-open={open}
        data-testid="card-quick-add"
        className={cn(
          "product-card-quick-add pointer-events-auto absolute inset-x-2 bottom-2 flex flex-col gap-1.5 rounded-xl border border-border/60 bg-card/92 p-2 shadow-lg ring-1 ring-foreground/5 backdrop-blur-md",
          "invisible translate-y-2.5 scale-[0.98] opacity-0 transition-[opacity,transform,visibility] duration-200 ease-out",
          "group-hover/card:visible group-hover/card:translate-y-0 group-hover/card:scale-100 group-hover/card:opacity-100",
          "data-[open=true]:visible data-[open=true]:translate-y-0 data-[open=true]:scale-100 data-[open=true]:opacity-100",
        )}
      >
        {showHeader ? (
          <div className="flex items-center justify-between gap-2 px-0.5">
            <span className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
              {quickAdd.kind === "options" ? quickAdd.attributeName : t("card.quickAdd.label")}
            </span>
            {open ? (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="-m-1.5 size-11 lg:size-7"
                aria-label={t("card.quickAdd.close")}
                onClick={() => setOpen(false)}
              >
                <X aria-hidden className="size-3.5" />
              </Button>
            ) : null}
          </div>
        ) : null}

        {quickAdd.kind === "options" ? (
          <div className="flex flex-wrap gap-1">
            {quickAdd.options.map((o) => {
              const soldOut = o.stock <= 0;
              return (
                <Button
                  key={o.variantId}
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={soldOut}
                  aria-label={
                    soldOut
                      ? t("card.quickAdd.soldOutOption", { option: o.label })
                      : t("card.quickAdd.addOption", { name: productName, option: o.label })
                  }
                  className={cn(
                    "h-11 min-w-11 flex-1 rounded-lg bg-surface px-2 text-xs font-medium transition-colors hover:bg-primary hover:text-primary-foreground lg:h-8 lg:min-w-9",
                    soldOut && "line-through opacity-50",
                  )}
                  onClick={() => void add(o.variantId, o.stock)}
                >
                  {o.label}
                </Button>
              );
            })}
          </div>
        ) : quickAdd.kind === "single" ? (
          <div className="flex flex-col gap-1.5">
            <Button
              type="button"
              size="sm"
              className="h-11 w-full rounded-lg px-2 text-xs font-semibold shadow-xs lg:h-8"
              aria-label={t("card.quickAdd.addSingle", { name: productName })}
              onClick={() => void add(quickAdd.variantId, quickAdd.stock)}
            >
              <ShoppingBag aria-hidden className="size-3.5 shrink-0" />
              <span className="truncate">{t("card.quickAdd.addToBag")}</span>
            </Button>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                data-testid="card-buy-now-btn"
                aria-label={`${t("product.buyNow")} ${productName}`}
                className="h-11 min-w-0 flex-1 rounded-lg bg-brand px-2 text-xs font-semibold text-brand-foreground shadow-xs hover:bg-brand/90 lg:h-8"
                onClick={() => void buyNow(quickAdd.variantId, quickAdd.stock)}
              >
                <span className="truncate">{t("product.buyNow")}</span>
                <ArrowRight aria-hidden className="hidden size-3.5 shrink-0 sm:inline-block" />
              </Button>
              {effectiveWhatsappUrl ? (
                <Button
                  asChild
                  size="icon"
                  className="size-11 shrink-0 rounded-lg bg-whatsapp text-whatsapp-foreground shadow-xs hover:bg-whatsapp-hover lg:size-8"
                >
                  <a
                    href={buildWhatsAppChatUrl(
                      effectiveWhatsappUrl,
                      formatWhatsAppProductMessage(effectiveWhatsappTemplate, {
                        name: productName,
                        qty: 1,
                        price: track ? formatPKR(track.price) : "",
                        url: productUrl,
                      }),
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={t("product.whatsappOrderFor", { name: productName })}
                    title={t("product.whatsappOrder")}
                    data-testid="card-whatsapp-btn"
                    onClick={() =>
                      trackWhatsAppContact({
                        source: "product_card",
                        item: track ? { ...track, quantity: 1 } : undefined,
                      })
                    }
                  >
                    <WhatsAppIcon className="size-4" />
                  </a>
                </Button>
              ) : null}
            </div>
          </div>
        ) : (
          <Button
            type="button"
            size="sm"
            className="h-11 w-full rounded-lg text-xs font-semibold shadow-xs lg:h-8"
            aria-haspopup="dialog"
            onClick={() => {
              setOpen(false);
              setQuickViewMounted(true);
              setQuickViewOpen(true);
            }}
          >
            {t("card.quickAdd.chooseOptions")}
          </Button>
        )}
      </div>

      {quickViewMounted ? (
        <React.Suspense fallback={null}>
          <LazyProductQuickView slug={slug} open={quickViewOpen} onOpenChange={setQuickViewOpen} />
        </React.Suspense>
      ) : null}
    </div>
  );
}

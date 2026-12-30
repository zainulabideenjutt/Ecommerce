"use client";

import ShoppingBag from "lucide-react/icons/shopping-bag";
import { openCartDrawer } from "@/client/cart-drawer";
import { useCartBadgeCount } from "@/client/cart-facade";
import { useStoreSession } from "@/components/store/store-session-context";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n/store";

export function CartBagLink() {
  const { userId } = useStoreSession();
  const { count } = useCartBadgeCount(userId);
  const bagLabel =
    count === 0
      ? t("header.bagEmpty")
      : count === 1
        ? t("header.bagOne")
        : t("header.bagMany", { count });

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label={bagLabel}
      aria-haspopup="dialog"
      className="relative text-muted-foreground lg:size-11"
      onClick={() => openCartDrawer()}
    >
      <ShoppingBag aria-hidden className="size-5" />
      {count > 0 ? (
        <span
          aria-hidden
          data-testid="cart-badge-count"
          className="absolute top-1.5 end-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary-soft px-1 text-[0.625rem] font-bold text-primary-foreground lg:top-0.5 lg:end-0.5 lg:h-4.5 lg:min-w-4.5 tabular-nums"
        >
          {count > 99 ? "99+" : count}
        </span>
      ) : null}
    </Button>
  );
}

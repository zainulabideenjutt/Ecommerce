"use client";

import Link from "next/link";
import ShoppingBag from "lucide-react/icons/shopping-bag";
import { useCartCount } from "@/client/cart-store";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { routes } from "./links";

export function CartBagLink() {
  const { count } = useCartCount();
  const bagLabel =
    count === 0
      ? t("header.bagEmpty")
      : count === 1
        ? t("header.bagOne")
        : t("header.bagMany", { count });

  return (
    <Button variant="ghost" size="icon" asChild className="relative -me-2 lg:size-11">
      <Link href={routes.cart} aria-label={bagLabel}>
        <ShoppingBag aria-hidden className="size-5" />
        {count > 0 ? (
          <span
            aria-hidden
            data-testid="cart-badge-count"
            className="absolute top-1 end-0.5 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-sale px-1 text-[0.625rem] font-semibold text-destructive-foreground tabular-nums"
          >
            {count > 99 ? "99+" : count}
          </span>
        ) : null}
      </Link>
    </Button>
  );
}

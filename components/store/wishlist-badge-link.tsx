"use client";

import Link from "next/link";
import Heart from "lucide-react/icons/heart";
import { useStoreWishlistCount } from "@/components/store/wishlist-provider";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n/store";
import { routes } from "./links";

export function WishlistBadgeLink() {
  const { count } = useStoreWishlistCount();
  const wishlistLabel =
    count === 0
      ? t("header.wishlistEmpty")
      : count === 1
        ? t("header.wishlistOne")
        : t("header.wishlistMany", { count });

  return (
    <Button variant="ghost" size="icon" asChild className="relative text-muted-foreground lg:size-11">
      <Link href={routes.wishlist} prefetch={false} aria-label={wishlistLabel} data-testid="header-wishlist-link">
        <Heart aria-hidden className="size-5" />
        {count > 0 ? (
          <span
            aria-hidden
            data-testid="wishlist-badge-count"
            className="absolute top-1.5 end-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand px-1 text-[0.625rem] font-bold lg:top-0.5 lg:end-0.5 lg:h-4.5 lg:min-w-4.5 text-brand-foreground tabular-nums"
          >
            {count > 99 ? "99+" : count}
          </span>
        ) : null}
      </Link>
    </Button>
  );
}

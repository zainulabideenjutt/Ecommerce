import type { Metadata } from "next";
import { CartPage } from "@/components/store/cart/cart-page";
import { t } from "@/i18n";
import { getDb } from "@/server/db/client";
import { getPopularProducts } from "@/server/services/search";

// The bag lives in the browser (FR-5.1 guest); prices and stock come from POST /api/cart/quote (NFR-15).
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: t("cart.title"),
  robots: { index: false },
};

export default function CartRoute() {
  const popularProducts = getPopularProducts(getDb(), 4);
  return <CartPage popularProducts={popularProducts} />;
}

import type { Metadata } from "next";
import { WishlistView } from "@/components/store/account/wishlist-view";
import { t } from "@/i18n";

export const metadata: Metadata = {
  title: t("wishlist.title"),
  description: t("wishlist.metaDescription"),
  robots: { index: false },
};

export default function WishlistPage() {
  return <WishlistView />;
}

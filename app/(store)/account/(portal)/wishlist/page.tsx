import type { Metadata } from "next";
import { headers } from "next/headers";
import { WishlistView } from "@/components/store/account/wishlist-view";
import { t } from "@/i18n";
import { getUserFromHeaders } from "@/server/auth/middleware";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: t("wishlist.title"),
  description: t("wishlist.metaDescription"),
  robots: { index: false },
};

// Guests keep a device wishlist on a plain page; signed-in customers get it inside the account portal.
export default async function WishlistPage() {
  const user = await getUserFromHeaders(await headers());
  return <WishlistView signedIn={Boolean(user)} />;
}

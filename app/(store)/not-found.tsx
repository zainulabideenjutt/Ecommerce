import type { Metadata } from "next";
import { NotFoundContent } from "@/components/store/not-found-content";
import { t } from "@/i18n";

export const metadata: Metadata = { title: t("notFound.title"), robots: { index: false } };

// Inside the store shell the layout already provides the header and footer.
export default function StoreNotFound() {
  return <NotFoundContent />;
}

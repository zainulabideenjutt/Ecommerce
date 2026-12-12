import type { Metadata } from "next";
import { requireCustomerPage } from "@/components/store/account/auth-guard";
import { MyReviewsView } from "@/components/store/reviews/my-reviews";
import { t } from "@/i18n";
import { getDb } from "@/server/db/client";
import { listMyReviews } from "@/server/services/reviews";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: t("reviews.mine.title"),
  robots: { index: false },
};

export default async function AccountReviewsPage() {
  const user = await requireCustomerPage("/account/reviews");
  return <MyReviewsView {...listMyReviews(getDb(), user)} />;
}

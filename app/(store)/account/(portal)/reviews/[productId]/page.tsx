import type { Metadata } from "next";
import ArrowLeft from "lucide-react/icons/arrow-left";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireCustomerPage } from "@/components/store/account/auth-guard";
import { ItemThumb } from "@/components/store/orders/order-parts";
import { ReviewForm } from "@/components/store/reviews/review-form";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { getDb } from "@/server/db/client";
import { listMyReviews } from "@/server/services/reviews";
import { formatDate } from "@/shared/format";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: t("reviews.write.title"),
  robots: { index: false },
};

// FR-9.2: only a customer with a delivered order for this product gets the form, once.
export default async function WriteReviewPage({ params }: { params: Promise<{ productId: string }> }) {
  const productId = Number((await params).productId);
  if (!Number.isInteger(productId) || productId < 1) notFound();
  const user = await requireCustomerPage(`/account/reviews/${productId}`);
  const mine = listMyReviews(getDb(), user);
  const product = mine.reviewable.find((p) => p.productId === productId);
  const reviewed = mine.reviews.some((r) => r.productId === productId);

  return (
    <div className="flex w-full max-w-xl flex-col gap-5">
      <Link href="/account/reviews" className="inline-flex min-h-11 w-fit items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft aria-hidden className="size-4" />
        {t("reviews.write.back")}
      </Link>
      <h1 className="font-heading text-2xl font-semibold tracking-tight sm:text-3xl">{t("reviews.write.title")}</h1>
      {product ? (
        <>
          <div className="flex items-center gap-4 rounded-xl bg-card p-4 shadow-card sm:p-5">
            <ItemThumb image={product.image} />
            <div className="flex min-w-0 flex-col gap-0.5">
              <p className="font-medium">{product.productName}</p>
              {product.variantLabel ? <p className="text-sm text-muted-foreground">{product.variantLabel}</p> : null}
              <p className="text-sm text-muted-foreground">{t("reviews.mine.deliveredOn", { date: formatDate(product.deliveredAt) })}</p>
            </div>
          </div>
          <ReviewForm productId={product.productId} />
        </>
      ) : (
        <div role="status" data-testid="review-unavailable" className="flex flex-col items-start gap-4 rounded-xl bg-surface p-5 text-sm">
          <p>{reviewed ? t("reviews.server.exists") : t("reviews.server.notAllowed")}</p>
          <Button asChild variant="outline" className="h-11">
            <Link href={reviewed ? "/account/reviews" : "/account/orders"}>{reviewed ? t("reviews.write.seeMine") : t("reviews.write.seeOrders")}</Link>
          </Button>
        </div>
      )}
    </div>
  );
}

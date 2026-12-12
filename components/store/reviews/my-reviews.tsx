import Link from "next/link";
import { StarRating } from "@/components/star-rating";
import { ItemThumb } from "@/components/store/orders/order-parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { formatDate } from "@/shared/format";
import type { MyReviewsResult, ReviewStatus } from "@/shared/reviews";
import { ReviewPhotoLink } from "./review-photo";

// FR-9.2: delivered products waiting for a review, and the customer's own reviews with their
// approval status (Stitch "Zain Wear — Customer Account My Reviews").

const STATUS_VARIANT: Record<ReviewStatus, "warning" | "brand" | "secondary"> = { pending: "warning", approved: "brand", hidden: "secondary" };

export function MyReviewsView({ reviewable, reviews }: MyReviewsResult) {
  return (
    <>
      <h1 className="font-heading text-2xl font-semibold tracking-tight sm:text-3xl">{t("reviews.mine.title")}</h1>

      <section aria-labelledby="to-review-heading" className="flex flex-col gap-4">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="to-review-heading" className="font-heading text-lg font-semibold">
            {t("reviews.mine.waitingTitle")}
          </h2>
          {reviewable.length > 0 ? (
            <span className="text-sm text-muted-foreground tabular-nums">
              {reviewable.length === 1 ? t("reviews.mine.itemOne") : t("reviews.mine.itemMany", { count: reviewable.length })}
            </span>
          ) : null}
        </div>
        {reviewable.length > 0 ? (
          <ul className="flex flex-col gap-3">
            {reviewable.map((item) => (
              <li key={item.productId} data-testid="reviewable" className="flex flex-col gap-4 rounded-xl bg-card p-4 shadow-card sm:flex-row sm:items-center sm:p-5">
                <div className="flex min-w-0 flex-1 items-center gap-4">
                  <ItemThumb image={item.image} />
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <Link href={item.productHref} className="font-medium underline-offset-4 hover:underline">
                      {item.productName}
                    </Link>
                    {item.variantLabel ? <p className="text-sm text-muted-foreground">{item.variantLabel}</p> : null}
                    <p className="text-sm text-muted-foreground">{t("reviews.mine.deliveredOn", { date: formatDate(item.deliveredAt) })}</p>
                  </div>
                </div>
                <Button asChild className="h-11 w-full shrink-0 px-5 sm:w-auto">
                  <Link href={`/account/reviews/${item.productId}`} aria-label={t("reviews.mine.writeFor", { name: item.productName })}>
                    {t("reviews.mine.write")}
                  </Link>
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-xl bg-surface px-5 py-6 text-center text-sm text-muted-foreground">{t("reviews.mine.nothing")}</p>
        )}
      </section>

      {reviews.length > 0 ? (
        <section aria-labelledby="my-reviews-heading" className="flex flex-col gap-4">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="my-reviews-heading" className="font-heading text-lg font-semibold">
              {t("reviews.mine.yoursTitle")}
            </h2>
            <span className="text-sm text-muted-foreground tabular-nums">
              {reviews.length === 1 ? t("reviews.mine.reviewOne") : t("reviews.mine.reviewMany", { count: reviews.length })}
            </span>
          </div>
          <ul className="flex flex-col gap-3">
            {reviews.map((review) => (
              <li key={review.id} data-testid="my-review" className="flex flex-col gap-4 rounded-xl bg-card p-4 shadow-card sm:p-5">
                <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
                  <ItemThumb image={review.image} className="w-12" />
                  <div className="flex min-w-[55%] flex-1 flex-col gap-1.5">
                    {review.productHref ? (
                      <Link href={review.productHref} className="font-medium underline-offset-4 hover:underline">
                        {review.productName}
                      </Link>
                    ) : (
                      <p className="font-medium">{review.productName}</p>
                    )}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <StarRating rating={review.rating} />
                      <span className="text-sm text-muted-foreground">{formatDate(review.createdAt)}</span>
                    </div>
                  </div>
                  <Badge variant={STATUS_VARIANT[review.status]}>{review.statusLabel}</Badge>
                </div>
                <p className="max-w-prose text-sm leading-relaxed break-words whitespace-pre-line">{review.body}</p>
                {review.photo ? <ReviewPhotoLink photo={review.photo} name={review.productName} className="size-16" /> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

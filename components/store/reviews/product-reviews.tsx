"use client";

import CircleCheck from "lucide-react/icons/circle-check";
import Link from "next/link";
import * as React from "react";
import { StarRating } from "@/components/star-rating";
import { accountApi } from "@/components/store/account/account-api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { formatDate } from "@/shared/format";
import type { ProductReviewsResult } from "@/shared/reviews";
import { ReviewPhotoLink } from "./review-photo";

// FR-4.6: approved reviews and the rating summary (Stitch "Zain Wear — Product Reviews Section").
// The first page is server-rendered; "Show more reviews" loads the rest.
export function ProductReviews({ productId, slug, initial }: { productId: number; slug: string; initial: ProductReviewsResult }) {
  const [list, setList] = React.useState(initial);
  const [loading, setLoading] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => {
    setList(initial);
    setFailed(false);
  }, [initial]);
  const { summary } = initial;

  async function showMore() {
    setLoading(true);
    setFailed(false);
    try {
      const next = await accountApi.getProductReviews(slug, list.page + 1);
      setList((prev) => {
        const seen = new Set(prev.reviews.map((r) => r.id));
        return { ...next, reviews: [...prev.reviews, ...next.reviews.filter((r) => !seen.has(r.id))] };
      });
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <section id="reviews" aria-labelledby="reviews-heading" className="flex scroll-mt-24 flex-col gap-4 lg:gap-6">
      <h2 id="reviews-heading" className="font-heading text-lg font-semibold tracking-tight lg:text-2xl">
        {t("product.reviews.heading")}
      </h2>
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12 lg:gap-8">
        <div className="flex flex-col gap-5 rounded-xl bg-card p-5 shadow-card lg:col-span-4 lg:p-6">
          {summary.count > 0 ? (
            <>
              <div className="flex items-center gap-4">
                <p data-testid="reviews-average" className="font-heading text-4xl font-semibold tracking-tight tabular-nums lg:text-5xl">
                  {summary.average.toFixed(1)}
                </p>
                <div className="flex flex-col gap-1">
                  <StarRating rating={summary.average} />
                  <p className="text-sm text-muted-foreground">
                    {summary.count === 1 ? t("product.reviews.basedOnOne") : t("product.reviews.basedOn", { count: summary.count })}
                  </p>
                </div>
              </div>
              <ul className="flex flex-col gap-2.5">
                {summary.breakdown.map((row) => (
                  <li key={row.rating} className="flex items-center gap-3 text-sm text-muted-foreground tabular-nums">
                    <span className="w-14 shrink-0">{row.rating === 1 ? t("product.reviews.oneStar") : t("product.reviews.stars", { count: row.rating })}</span>
                    <span aria-hidden className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-mid">
                      <span className="block h-full rounded-full bg-brand" style={{ width: `${(row.count / summary.count) * 100}%` }} />
                    </span>
                    <span className="w-8 shrink-0 text-right text-foreground">{row.count}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <div className="flex flex-col gap-1">
              <p className="text-base font-semibold">{t("product.reviews.emptyTitle")}</p>
              <p className="text-sm text-muted-foreground">{t("product.reviews.emptyBody")}</p>
            </div>
          )}
          <div className="flex flex-col gap-2 border-t pt-5">
            <Button asChild variant="outline" className="h-11 w-full">
              <Link href={`/account/reviews/${productId}`}>{t("product.reviews.write")}</Link>
            </Button>
            <p className="text-xs text-muted-foreground">{t("product.reviews.writeHint")}</p>
          </div>
        </div>

        {list.reviews.length > 0 ? (
          <div className="flex min-w-0 flex-col items-start gap-4 lg:col-span-8">
            <ul className="flex w-full flex-col gap-4" data-testid="product-reviews">
              {list.reviews.map((review) => (
                <li key={review.id} className="flex flex-col gap-3 rounded-xl bg-surface p-5">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <StarRating rating={review.rating} />
                    <span className="text-sm font-semibold">{review.authorName}</span>
                    <Badge variant="brand">
                      <CircleCheck aria-hidden />
                      {t("product.reviews.verified")}
                    </Badge>
                    <time dateTime={new Date(review.createdAt).toISOString()} className="text-xs text-muted-foreground sm:ml-auto">
                      {formatDate(review.createdAt)}
                    </time>
                  </div>
                  <p className="text-sm leading-relaxed break-words whitespace-pre-line lg:text-base">{review.body}</p>
                  {review.photo ? <ReviewPhotoLink photo={review.photo} name={review.authorName} /> : null}
                </li>
              ))}
            </ul>
            {failed ? (
              <p role="alert" className="text-sm text-destructive">
                {t("product.reviews.loadFailed")}
              </p>
            ) : null}
            {list.hasMore ? (
              <Button type="button" variant="outline" className="h-11 px-5" disabled={loading} onClick={() => void showMore()}>
                {loading ? t("product.reviews.loading") : t("product.reviews.showMore")}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}

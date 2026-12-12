import MessageSquareText from "lucide-react/icons/message-square-text";
import Search from "lucide-react/icons/search";
import Link from "next/link";
import { StarRating } from "@/components/star-rating";
import { ItemThumb } from "@/components/store/orders/order-parts";
import { ReviewPhotoLink } from "@/components/store/reviews/review-photo";
import { Badge } from "@/components/ui/badge";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { formatDate } from "@/shared/format";
import { ADMIN_REVIEW_TABS, type AdminReviewListResult, type AdminReviewRow, type AdminReviewTab, type ReviewStatus } from "@/shared/reviews";
import { ReviewActions } from "./review-actions";

// Server-rendered pieces of /admin/reviews (Stitch "Zain Wear — Admin Reviews"). FR-A5.3.

const STATUS_VARIANT: Record<ReviewStatus, "warning" | "brand" | "secondary"> = { pending: "warning", approved: "brand", hidden: "secondary" };

export interface ReviewFilters {
  tab: AdminReviewTab;
  q?: string;
  rating?: number;
}

export function reviewsHref({ tab, q, rating }: ReviewFilters, page = 1): string {
  const sp = new URLSearchParams();
  if (tab !== "pending") sp.set("tab", tab);
  if (q) sp.set("q", q);
  if (rating) sp.set("rating", String(rating));
  if (page > 1) sp.set("page", String(page));
  const s = sp.toString();
  return `/admin/reviews${s ? `?${s}` : ""}`;
}

export function ReviewTabs({ filters, counts }: { filters: ReviewFilters; counts: AdminReviewListResult["counts"] }) {
  return (
    <nav aria-label={t("reviews.admin.tabsLabel")} className="mb-5 flex max-w-full items-center gap-1 overflow-x-auto border-b">
      {ADMIN_REVIEW_TABS.map((tab) => {
        const active = tab === filters.tab;
        const label = tab === "all" ? t("reviews.admin.tabAll") : t(`reviews.status.${tab}`);
        return (
          <Link
            key={tab}
            href={reviewsHref({ ...filters, tab })}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px inline-flex min-h-11 shrink-0 items-center gap-2 border-b-2 px-3 text-sm font-medium whitespace-nowrap transition-colors lg:min-h-10",
              active ? "border-brand text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {label}
            {tab === "pending" && counts.pending ? (
              <span className={cn("rounded-full px-1.5 text-xs tabular-nums", active ? "bg-brand-soft text-brand-soft-foreground" : "bg-surface-mid")}>{counts.pending}</span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}

export function ReviewSearch({ tab, q, rating }: ReviewFilters) {
  return (
    <form action="/admin/reviews" role="search" className="w-full lg:max-w-md">
      {tab !== "pending" ? <input type="hidden" name="tab" value={tab} /> : null}
      {rating ? <input type="hidden" name="rating" value={rating} /> : null}
      <InputGroup className="h-11 bg-card lg:h-9">
        <InputGroupAddon>
          <Search aria-hidden />
        </InputGroupAddon>
        <InputGroupInput name="q" type="search" defaultValue={q} placeholder={t("reviews.admin.search")} aria-label={t("reviews.admin.search")} />
      </InputGroup>
    </form>
  );
}

export function ReviewList({ rows, filtered, canSeeOrders, canSeeProducts }: { rows: AdminReviewRow[]; filtered: boolean; canSeeOrders: boolean; canSeeProducts: boolean }) {
  if (rows.length === 0) {
    return (
      <Empty className="rounded-xl bg-card shadow-card">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <MessageSquareText aria-hidden />
          </EmptyMedia>
          <EmptyTitle>{filtered ? t("reviews.admin.noMatchTitle") : t("reviews.admin.emptyTitle")}</EmptyTitle>
          <EmptyDescription>{filtered ? t("reviews.admin.noMatchBody") : t("reviews.admin.emptyBody")}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  return (
    <ul className="flex flex-col gap-4">
      {rows.map((r) => (
        <li key={r.id} data-testid={`review-${r.id}`} className="flex flex-col gap-4 rounded-xl bg-card p-4 shadow-card lg:flex-row lg:items-start lg:gap-6 lg:p-5">
          <div className="flex min-w-0 flex-1 gap-4">
            <ItemThumb image={r.image} className="w-14 lg:w-16" />
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {canSeeProducts ? (
                  <Link href={`/admin/products/${r.productId}`} className="font-semibold text-brand underline-offset-4 hover:underline">
                    {r.productName}
                  </Link>
                ) : (
                  <span className="font-semibold">{r.productName}</span>
                )}
                <Badge variant={STATUS_VARIANT[r.status]}>{r.statusLabel}</Badge>
              </div>
              <StarRating rating={r.rating} />
              <p className="max-w-prose text-sm leading-relaxed break-words whitespace-pre-line">{r.body}</p>
              {r.photo ? <ReviewPhotoLink photo={r.photo} name={r.customerName} className="size-16" /> : null}
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">{r.customerName}</span>
                {r.orderNumber ? (
                  <>
                    <span aria-hidden>·</span>
                    {canSeeOrders && r.orderId ? (
                      <Link href={`/admin/orders/${r.orderId}`} className="underline-offset-4 hover:text-foreground hover:underline">
                        {t("reviews.admin.order", { number: r.orderNumber })}
                      </Link>
                    ) : (
                      <span>{t("reviews.admin.order", { number: r.orderNumber })}</span>
                    )}
                  </>
                ) : null}
                <span aria-hidden>·</span>
                <span>{formatDate(r.createdAt)}</span>
              </p>
            </div>
          </div>
          <ReviewActions id={r.id} status={r.status} customer={r.customerName} />
        </li>
      ))}
    </ul>
  );
}

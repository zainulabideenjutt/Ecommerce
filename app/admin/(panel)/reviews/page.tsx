import type { Metadata } from "next";
import { PageHeader, NoAccess } from "@/components/admin/admin-shell";
import { Pager } from "@/components/admin/pager";
import { ReviewRatingFilter } from "@/components/admin/reviews/review-actions";
import { ReviewList, ReviewSearch, ReviewTabs, reviewsHref, type ReviewFilters } from "@/components/admin/reviews/review-parts";
import { t } from "@/i18n";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { listAdminReviews } from "@/server/services/reviews";
import { can } from "@/shared/permissions";
import { adminReviewListQuerySchema } from "@/shared/reviews";

export const metadata: Metadata = { title: "Reviews" };

// FR-A5.3: approve, hide or delete product reviews, newest first (Stitch "Admin Reviews").
export default async function ReviewsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const staff = await requireStaffPage();
  if (!can(staff, "marketing.reviews")) return <NoAccess />;
  const raw = await searchParams;
  const parsed = adminReviewListQuerySchema.safeParse({ tab: raw.tab, q: raw.q || undefined, rating: raw.rating || undefined, page: raw.page });
  const query = parsed.success ? parsed.data : adminReviewListQuerySchema.parse({});
  const { rows, total, page, pageSize, counts } = listAdminReviews(getDb(), query);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const filters: ReviewFilters = { tab: query.tab, q: query.q, rating: query.rating };
  const params: Record<string, string> = { ...(query.tab !== "pending" ? { tab: query.tab } : {}), ...(query.q ? { q: query.q } : {}) };

  return (
    <>
      <PageHeader title={t("reviews.admin.title")} description={t("reviews.admin.subtitle")} />
      <ReviewTabs filters={filters} counts={counts} />
      <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <ReviewSearch {...filters} />
        <ReviewRatingFilter rating={query.rating} params={params} />
      </div>
      <ReviewList rows={rows} filtered={Boolean(query.q || query.rating)} canSeeOrders={can(staff, "orders.view")} canSeeProducts={can(staff, "catalog.products")} />
      <Pager
        label={t("reviews.admin.pages")}
        page={page}
        pages={pages}
        prev={page > 1 ? reviewsHref(filters, page - 1) : undefined}
        next={page < pages ? reviewsHref(filters, page + 1) : undefined}
      />
    </>
  );
}

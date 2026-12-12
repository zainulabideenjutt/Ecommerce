"use client";

import Trash2 from "lucide-react/icons/trash-2";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { errorText } from "@/client/admin-orders";
import { adminReviewsApi } from "@/client/admin-reviews";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { OptionSelect } from "@/components/admin/fields";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { REVIEW_RATINGS, type ReviewStatus } from "@/shared/reviews";

// Approve, hide and delete for one review (FR-A5.3).
export function ReviewActions({ id, status, customer }: { id: number; status: ReviewStatus; customer: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [refreshing, startTransition] = useTransition();

  async function moderate(next: "approved" | "hidden") {
    setBusy(true);
    try {
      await adminReviewsApi.moderate(id, { status: next });
      toast.success(next === "approved" ? t("reviews.admin.approved") : t("reviews.admin.hiddenDone"));
      startTransition(() => router.refresh());
    } catch (error) {
      toast.error(errorText(error, t("reviews.admin.failed")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex shrink-0 items-center gap-2">
      {status !== "approved" ? (
        <Button type="button" className="h-11 flex-1 px-4 lg:h-9 lg:flex-none" disabled={busy || refreshing} onClick={() => void moderate("approved")} aria-label={t("reviews.admin.approveAria", { name: customer })}>
          {t("reviews.admin.approve")}
        </Button>
      ) : null}
      {status !== "hidden" ? (
        <Button type="button" variant="outline" className="h-11 flex-1 px-4 lg:h-9 lg:flex-none" disabled={busy || refreshing} onClick={() => void moderate("hidden")} aria-label={t("reviews.admin.hideAria", { name: customer })}>
          {t("reviews.admin.hide")}
        </Button>
      ) : null}
      <ConfirmDialog
        trigger={
          <Button type="button" variant="ghost" size="icon" className="size-11 text-destructive hover:bg-destructive-soft hover:text-destructive lg:size-9" aria-label={t("reviews.admin.deleteAria", { name: customer })}>
            <Trash2 />
          </Button>
        }
        title={t("reviews.admin.deleteTitle")}
        description={t("reviews.admin.deleteBody", { name: customer })}
        confirmLabel={t("reviews.admin.delete")}
        pendingLabel={t("reviews.admin.deleting")}
        danger
        onConfirm={async () => {
          await adminReviewsApi.remove(id);
          toast.success(t("reviews.admin.deleted"));
          startTransition(() => router.refresh());
        }}
      />
    </div>
  );
}

/** Rating filter; the value lives in the URL like the tab and the search. */
export function ReviewRatingFilter({ rating, params }: { rating?: number; params: Record<string, string> }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <OptionSelect
      id="review-rating"
      label={t("reviews.admin.ratingLabel")}
      hideLabel
      className="w-full lg:w-44"
      disabled={pending}
      value={rating ? String(rating) : "all"}
      options={[
        { value: "all", label: t("reviews.admin.allRatings") },
        ...REVIEW_RATINGS.map((r) => ({ value: String(r), label: r === 1 ? t("product.reviews.oneStar") : t("product.reviews.stars", { count: r }) })),
      ]}
      onValueChange={(value) => {
        const sp = new URLSearchParams(params);
        if (value !== "all") sp.set("rating", value);
        const s = sp.toString();
        startTransition(() => router.push(`/admin/reviews${s ? `?${s}` : ""}`));
      }}
    />
  );
}

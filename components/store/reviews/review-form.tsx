"use client";

import Camera from "lucide-react/icons/camera";
import Info from "lucide-react/icons/info";
import Star from "lucide-react/icons/star";
import X from "lucide-react/icons/x";
import { useRouter } from "next/navigation";
import * as React from "react";
import { toast } from "sonner";
import { StoreApiError } from "@/client/orders-api";
import { accountApi } from "@/components/store/account/account-api";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { t, type MessageKey } from "@/i18n";
import { cn } from "@/lib/utils";
import { REVIEW_BODY_MAX, REVIEW_PHOTO_ACCEPT, REVIEW_PHOTO_MAX_BYTES, reviewInputSchema } from "@/shared/reviews";

// FR-9.2: stars, text and an optional photo (Stitch "Zain Wear — Mobile Write a Review").
// The server checks the delivered order and the one-review rule again.

const STARS = [1, 2, 3, 4, 5] as const;

export function ReviewForm({ productId }: { productId: number }) {
  const router = useRouter();
  const [rating, setRating] = React.useState(0);
  const [hovered, setHovered] = React.useState(0);
  const [body, setBody] = React.useState("");
  const [photo, setPhoto] = React.useState<File | null>(null);
  const [preview, setPreview] = React.useState<string | null>(null);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [formError, setFormError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const shown = hovered || rating;

  React.useEffect(() => {
    if (!photo) return setPreview(null);
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  function pickPhoto(file: File | undefined) {
    setErrors((e) => ({ ...e, photo: "" }));
    if (!file) return;
    const problem = !REVIEW_PHOTO_ACCEPT.split(",").includes(file.type) ? t("reviews.server.photoType") : file.size > REVIEW_PHOTO_MAX_BYTES ? t("reviews.server.photoTooLarge") : null;
    if (problem) {
      if (fileRef.current) fileRef.current.value = "";
      return setErrors((e) => ({ ...e, photo: problem }));
    }
    setPhoto(file);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const parsed = reviewInputSchema.safeParse({ rating, body });
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0] ?? "data")] ??= issue.message;
      setErrors(next);
      document.getElementById(next.rating ? "review-star-1" : "review-body")?.focus();
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      await accountApi.createReview(productId, parsed.data, photo);
      toast.success(t("reviews.write.sent"));
      router.replace("/account/reviews");
      router.refresh();
    } catch (error) {
      if (error instanceof StoreApiError) {
        setErrors(error.fields);
        if (Object.keys(error.fields).length === 0) setFormError(error.message);
      } else setFormError(t("orders.ui.error.generic"));
      setBusy(false);
    }
  }

  return (
    <form noValidate onSubmit={(e) => void submit(e)} className="flex flex-col gap-5">
      <div className="flex flex-col gap-6 rounded-xl bg-card p-5 shadow-card sm:p-6">
        <fieldset aria-describedby={errors.rating ? "review-rating-error" : undefined}>
          <legend className="mb-2 text-sm font-medium">{t("reviews.write.rating")}</legend>
          <div className="flex flex-wrap items-center gap-x-3">
            <div className="-ml-2 flex" onMouseLeave={() => setHovered(0)}>
              {STARS.map((value) => (
                <label key={value} className="relative flex size-12 cursor-pointer items-center justify-center rounded-lg has-focus-visible:ring-3 has-focus-visible:ring-ring/50" onMouseEnter={() => setHovered(value)}>
                  <input
                    id={`review-star-${value}`}
                    type="radio"
                    name="rating"
                    value={value}
                    checked={rating === value}
                    onChange={() => {
                      setRating(value);
                      setErrors((prev) => ({ ...prev, rating: "" }));
                    }}
                    className="sr-only"
                    aria-label={`${t("reviews.stars", { rating: value })}, ${t(`reviews.rating.${value}` as MessageKey)}`}
                  />
                  <Star aria-hidden className={cn("size-8", value <= shown ? "fill-current text-highlight" : "text-muted-foreground/50")} />
                </label>
              ))}
            </div>
            <span aria-hidden className="text-sm font-medium">
              {shown ? t(`reviews.rating.${shown}` as MessageKey) : null}
            </span>
          </div>
          {errors.rating ? (
            <p id="review-rating-error" role="alert" className="mt-1 text-sm text-destructive">
              {errors.rating}
            </p>
          ) : null}
        </fieldset>

        <Field data-invalid={errors.body ? true : undefined}>
          <FieldLabel htmlFor="review-body">{t("reviews.write.body")}</FieldLabel>
          <Textarea
            id="review-body"
            className="min-h-32"
            maxLength={REVIEW_BODY_MAX}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={t("reviews.write.placeholder")}
            aria-invalid={errors.body ? true : undefined}
            aria-describedby="review-body-hint"
          />
          {errors.body ? <FieldError role="alert">{errors.body}</FieldError> : null}
          <div className="flex items-start justify-between gap-4 text-sm text-muted-foreground">
            <p id="review-body-hint">{t("reviews.write.hint")}</p>
            <span className="shrink-0 tabular-nums">{t("reviews.write.count", { count: body.length, max: REVIEW_BODY_MAX })}</span>
          </div>
        </Field>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-medium">{t("reviews.write.photo")}</legend>
          <input ref={fileRef} id="review-photo" type="file" accept={REVIEW_PHOTO_ACCEPT} className="peer sr-only" onChange={(e) => pickPhoto(e.target.files?.[0])} />
          {photo && preview ? (
            <div className="flex items-center gap-3 rounded-xl border bg-card p-3">
              {/* eslint-disable-next-line @next/next/no-img-element -- local preview of the chosen file */}
              <img src={preview} alt="" className="size-16 rounded-lg object-cover" />
              <span className="min-w-0 flex-1 truncate text-sm">{photo.name}</span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-11"
                aria-label={t("reviews.write.removePhoto")}
                onClick={() => {
                  setPhoto(null);
                  if (fileRef.current) fileRef.current.value = "";
                }}
              >
                <X />
              </Button>
            </div>
          ) : (
            <label
              htmlFor="review-photo"
              className="flex min-h-28 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed bg-surface/50 px-4 py-5 text-center transition-colors peer-focus-visible:ring-3 peer-focus-visible:ring-ring/50 hover:bg-surface"
            >
              <Camera aria-hidden className="size-6 text-muted-foreground" />
              <span className="font-medium">{t("reviews.write.addPhoto")}</span>
            </label>
          )}
          {errors.photo ? (
            <p role="alert" className="text-sm text-destructive">
              {errors.photo}
            </p>
          ) : null}
          <p className="text-sm text-muted-foreground">{t("reviews.write.photoHint")}</p>
        </fieldset>
      </div>

      <p className="flex items-start gap-3 rounded-xl bg-brand-soft p-4 text-sm text-brand-soft-foreground">
        <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
        {t("reviews.write.approvalNote")}
      </p>
      {formError ? (
        <p role="alert" className="rounded-lg bg-destructive-soft px-4 py-3 text-sm text-destructive-soft-foreground">
          {formError}
        </p>
      ) : null}
      <Button type="submit" size="lg" className="h-12 w-full text-base" disabled={busy}>
        {busy ? t("reviews.write.sending") : t("reviews.write.submit")}
      </Button>
    </form>
  );
}

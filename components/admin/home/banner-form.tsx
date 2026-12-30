"use client";

import { useForm } from "@tanstack/react-form";
import Trash2 from "lucide-react/icons/trash-2";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { adminFetch } from "@/client/admin-api";
import { prepareUploadImage, prepareUploadImageVariants } from "@/client/image-webp";
import { DraftImagePicker, SingleImagePicker } from "@/components/admin/catalog/image-picker";
import { schemaValidator, useFormErrors } from "@/components/admin/catalog/use-form-errors";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { SwitchField } from "@/components/admin/fields";
import { FormField } from "@/components/admin/form-field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FieldGroup } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { t } from "@/i18n";
import type { AdminBannerRow } from "@/server/services/home";
import { IMAGE_SIZES, imageUrl } from "@/shared/images";
import { bannerInputSchema, type BannerImageSlot } from "@/shared/storefront";

export function DeleteBannerButton({ id, title }: { id: number; title: string }) {
  const router = useRouter();
  return (
    <ConfirmDialog
      trigger={
        <Button type="button" variant="outline" className="text-destructive hover:text-destructive">
          <Trash2 aria-hidden />
          {t("admin.banners.delete")}
        </Button>
      }
      title={t("admin.banners.deleteTitle")}
      description={t("admin.banners.deleteBody", { title })}
      confirmLabel={t("admin.banners.deleteConfirm")}
      pendingLabel="Deleting…"
      danger
      onConfirm={async () => {
        await adminFetch(`/banners/${id}`, { method: "DELETE" });
        toast.success(t("admin.banners.deleted"));
        router.push("/admin/home-sections");
        router.refresh();
      }}
    />
  );
}

export function BannerForm({ banner }: { banner?: AdminBannerRow }) {
  const router = useRouter();
  const errors = useFormErrors();
  const mountedRef = useRef(true);

  const [imageKey, setImageKey] = useState<string | null>(banner?.imageKey ?? null);
  const [mobileImageKey, setMobileImageKey] = useState<string | null>(banner?.mobileImageKey ?? null);
  const [draftDesktop, setDraftDesktop] = useState<File | null>(null);
  const [draftMobile, setDraftMobile] = useState<File | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    setImageKey(banner?.imageKey ?? null);
    setMobileImageKey(banner?.mobileImageKey ?? null);
  }, [banner?.imageKey, banner?.mobileImageKey]);

  async function uploadSlot(bannerId: number, slot: BannerImageSlot, file: File) {
    const fd = new FormData();
    const widths = slot === "mobile" ? IMAGE_SIZES.bannerMobile : IMAGE_SIZES.banner;
    const maxWidth = slot === "mobile" ? 768 : 1280;
    const variants = await prepareUploadImageVariants(file, widths, { maxWidth });
    const primary = variants.at(-1)?.file ?? (await prepareUploadImage(file, { maxWidth }));
    fd.append("file", primary);
    for (const v of variants) fd.append(`variant_${v.width}`, v.file);
    await adminFetch(`/banners/${bannerId}/image?slot=${slot}`, { body: fd });
  }

  async function pollBannerImage(bannerId: number, slot: BannerImageSlot, previousKey: string | null) {
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      if (!mountedRef.current) return;
      try {
        const latest = await adminFetch<AdminBannerRow>(`/banners/${bannerId}`);
        if (!mountedRef.current) return;
        const nextKey = slot === "mobile" ? latest.mobileImageKey : latest.imageKey;
        if (nextKey && nextKey !== previousKey) {
          if (slot === "mobile") {
            setMobileImageKey(nextKey);
          } else {
            setImageKey(nextKey);
          }
          router.refresh();
          return;
        }
      } catch {
        return;
      }
    }
  }

  const form = useForm({
    defaultValues: {
      title: banner?.title ?? "",
      linkUrl: banner?.linkUrl ?? "",
      isActive: banner?.isActive ?? true,
    },
    validators: { onSubmit: schemaValidator(bannerInputSchema) },
    onSubmit: async ({ value }) => {
      errors.reset();
      const body = {
        title: value.title,
        linkUrl: value.linkUrl,
        isActive: value.isActive,
      };
      try {
        if (banner) {
          await adminFetch(`/banners/${banner.id}`, { method: "PATCH", json: body });
          toast.success(t("admin.banners.saved"));
        } else {
          const created = await adminFetch<AdminBannerRow>("/banners", { json: body });
          const uploads: Array<{ slot: BannerImageSlot; file: File }> = [];
          if (draftDesktop) uploads.push({ slot: "desktop", file: draftDesktop });
          if (draftMobile) uploads.push({ slot: "mobile", file: draftMobile });

          if (uploads.length > 0) {
            const failed: string[] = [];
            for (const item of uploads) {
              try {
                await uploadSlot(created.id, item.slot, item.file);
              } catch (uploadErr) {
                failed.push(`${item.slot}: ${(uploadErr as Error).message}`);
              }
            }
            if (failed.length > 0) {
              toast.warning(t("admin.banners.created"), { description: failed.join(" · ") });
            } else {
              toast.success(t("admin.banners.created"), { description: t("admin.banners.imageUploaded") });
            }
          } else {
            toast.success(t("admin.banners.created"));
          }
        }
        router.push("/admin/home-sections");
        router.refresh();
      } catch (e) {
        errors.fromError(e);
      }
    },
  });

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void form.handleSubmit();
      }}
      className="flex flex-col gap-6"
    >
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Details</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-2">
              <form.Field name="title">
                {(field) => (
                  <FormField
                    id="banner-title"
                    label={t("admin.banners.field.title")}
                    errors={errors.errorsFor("title", field.state.meta.errors)}
                  >
                    <Input
                      id="banner-title"
                      autoComplete="off"
                      maxLength={120}
                      placeholder={t("admin.banners.field.titlePlaceholder")}
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(e) => field.handleChange(e.target.value)}
                    />
                  </FormField>
                )}
              </form.Field>

              <form.Field name="linkUrl">
                {(field) => (
                  <FormField
                    id="banner-link"
                    label={t("admin.banners.field.linkUrl")}
                    hint={t("admin.banners.field.linkHint")}
                    errors={errors.errorsFor("linkUrl", field.state.meta.errors)}
                  >
                    <Input
                      id="banner-link"
                      autoComplete="off"
                      autoCapitalize="none"
                      maxLength={500}
                      placeholder={t("admin.banners.field.linkPlaceholder")}
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(e) => field.handleChange(e.target.value)}
                    />
                  </FormField>
                )}
              </form.Field>
            </div>

            <form.Field name="isActive">
              {(field) => (
                <SwitchField
                  id="banner-active"
                  label={t("admin.banners.field.active")}
                  checked={field.state.value}
                  onCheckedChange={field.handleChange}
                />
              )}
            </form.Field>
          </FieldGroup>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Banner photos</h2>
          </CardTitle>
          <CardDescription>{t("admin.banners.field.mobileHint")}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-6 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              {banner ? (
                <SingleImagePicker
                  label={t("admin.banners.field.desktopImage")}
                  src={imageKey ? imageUrl(imageKey, 640) : null}
                  onUpload={async (file) => {
                    const prev = imageKey;
                    await uploadSlot(banner.id, "desktop", file);
                    toast.success(t("admin.banners.imageUploaded"));
                    void pollBannerImage(banner.id, "desktop", prev);
                  }}
                  onRemove={async () => {
                    await adminFetch(`/banners/${banner.id}/image?slot=desktop`, { method: "DELETE" });
                    setImageKey(null);
                    toast.success(t("admin.banners.imageRemoved"));
                    router.refresh();
                  }}
                />
              ) : (
                <DraftImagePicker
                  label={t("admin.banners.field.desktopImage")}
                  file={draftDesktop}
                  onChange={setDraftDesktop}
                />
              )}
              <p className="text-xs text-muted-foreground">{t("admin.banners.field.desktopHint")}</p>
            </div>

            <div className="flex flex-col gap-1.5">
              {banner ? (
                <SingleImagePicker
                  label={t("admin.banners.field.mobileImage")}
                  src={mobileImageKey ? imageUrl(mobileImageKey, 375) : null}
                  onUpload={async (file) => {
                    const prev = mobileImageKey;
                    await uploadSlot(banner.id, "mobile", file);
                    toast.success(t("admin.banners.imageUploaded"));
                    void pollBannerImage(banner.id, "mobile", prev);
                  }}
                  onRemove={async () => {
                    await adminFetch(`/banners/${banner.id}/image?slot=mobile`, { method: "DELETE" });
                    setMobileImageKey(null);
                    toast.success(t("admin.banners.imageRemoved"));
                    router.refresh();
                  }}
                />
              ) : (
                <DraftImagePicker
                  label={t("admin.banners.field.mobileImage")}
                  file={draftMobile}
                  onChange={setDraftMobile}
                />
              )}
              <p className="text-xs text-muted-foreground">{t("admin.banners.field.mobileHint")}</p>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="sticky bottom-0 z-20 -mx-4 bg-card shadow-card px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:bottom-4 md:mx-0 md:rounded-xl">
        <div className="flex items-center justify-between gap-3">
          <p
            role={errors.formError ? "alert" : undefined}
            className={errors.formError ? "text-sm text-destructive" : "hidden text-sm text-muted-foreground sm:block"}
          >
            {errors.formError ?? (banner
              ? "Photos save as soon as you pick them; other changes when you press Save. A banner shows on the store only once it has a desktop photo."
              : "Pick a desktop photo (and an optional mobile one), then save. A banner shows on the store only once it has a desktop photo.")}
          </p>
          <div className="ms-auto flex items-center gap-2">
            <Button type="button" variant="outline" asChild>
              <Link href="/admin/home-sections">{t("admin.banners.cancel")}</Link>
            </Button>
            <form.Subscribe selector={(s) => s.isSubmitting}>
              {(isSubmitting) => (
                <Button type="submit" disabled={isSubmitting}>
                  {isSubmitting ? <Spinner /> : null}
                  {isSubmitting
                    ? t("admin.banners.saving")
                    : banner
                      ? t("admin.banners.save")
                      : t("admin.banners.create")}
                </Button>
              )}
            </form.Subscribe>
          </div>
        </div>
      </div>
    </form>
  );
}

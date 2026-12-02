import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { BackBar } from "@/components/admin/crumbs";
import { BannerForm, DeleteBannerButton } from "@/components/admin/home/banner-form";
import { t } from "@/i18n";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { AppError } from "@/server/lib/errors";
import { getBanner, type AdminBannerRow } from "@/server/services/home";

export const metadata: Metadata = { title: "Edit banner" };

export default async function EditBannerPage({ params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaffPage();
  if (staff.role !== "admin") return <NoAccess />;

  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();

  let banner: AdminBannerRow;
  try {
    banner = getBanner(getDb(), id);
  } catch (err) {
    if (err instanceof AppError && err.status === 404) notFound();
    throw err;
  }

  return (
    <>
      <BackBar
        href="/admin/banners"
        label={t("admin.banners.back")}
        crumbs={[{ label: t("admin.banners.title"), href: "/admin/banners" }, { label: banner.title }]}
      />
      <PageHeader
        title={banner.title}
        description={banner.linkUrl ?? t("admin.banners.editTitle")}
        action={<DeleteBannerButton id={banner.id} title={banner.title} />}
      />
      <BannerForm banner={banner} />
    </>
  );
}

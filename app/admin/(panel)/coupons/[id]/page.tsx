import { can } from "@/shared/permissions";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { CouponForm, DeleteCouponButton } from "@/components/admin/coupons/coupon-form";
import { couponListPath } from "@/components/admin/coupons/coupon-helpers";
import type { TargetOption } from "@/components/admin/coupons/coupon-target-picker";
import { BackBar } from "@/components/admin/crumbs";
import { Badge } from "@/components/ui/badge";
import { t } from "@/i18n";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { AppError } from "@/server/lib/errors";
import { getAdminCoupon } from "@/server/services/admin-coupons";
import { getProduct, listProducts } from "@/server/services/products";
import { listCategoryTree } from "@/server/services/taxonomy";
import type { AdminCouponDetail, CouponStatus } from "@/shared/coupons";

export const metadata: Metadata = { title: t("admin.coupons.editTitle") };

const statusVariant: Record<CouponStatus, "success" | "info" | "warning" | "outline"> = {
  active: "success",
  scheduled: "info",
  expired: "warning",
  inactive: "outline",
};

export default async function EditCouponPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string }>;
}) {
  const staff = await requireStaffPage();
  if (!can(staff, "marketing.coupons")) return <NoAccess />;

  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();

  const db = getDb();
  let coupon: AdminCouponDetail;
  try {
    coupon = getAdminCoupon(db, id);
  } catch (err) {
    if (err instanceof AppError && err.status === 404) notFound();
    throw err;
  }

  const tree = listCategoryTree(db);
  const categories: TargetOption[] = [];
  for (const parent of tree) {
    categories.push({ id: parent.id, name: parent.name });
    for (const child of parent.children) {
      categories.push({ id: child.id, name: `${parent.name} › ${child.name}` });
    }
  }

  const products = listProducts(db, { page: 1, pageSize: 100 }).items.map((p) => ({
    id: p.id,
    name: p.name,
  }));
  const seenIds = new Set(products.map((p) => p.id));
  for (const pid of coupon.productIds) {
    if (seenIds.has(pid)) continue;
    try {
      const p = getProduct(db, pid);
      products.push({ id: p.id, name: p.name });
      seenIds.add(p.id);
    } catch {
      // Ignore deleted/missing referenced product
    }
  }

  const listHref = couponListPath((await searchParams).from);

  return (
    <>
      <BackBar
        href={listHref}
        label={t("admin.coupons.back")}
      />
      <PageHeader
        title={coupon.code}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge variant={statusVariant[coupon.status]}>{t(`admin.coupons.status.${coupon.status}`)}</Badge>
            <span className="tabular-nums">
              {t("admin.coupons.col.usage")}: {coupon.usedCount} / {coupon.usageLimit ?? "∞"}
            </span>
          </span>
        }
        action={<DeleteCouponButton id={coupon.id} code={coupon.code} usedCount={coupon.usedCount} listHref={listHref} />}
      />
      <CouponForm key={coupon.updatedAt} coupon={coupon} categories={categories} products={products} listHref={listHref} />
    </>
  );
}

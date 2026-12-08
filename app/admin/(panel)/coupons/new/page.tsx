import { can } from "@/shared/permissions";
import type { Metadata } from "next";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { CouponForm } from "@/components/admin/coupons/coupon-form";
import { couponListPath } from "@/components/admin/coupons/coupon-helpers";
import type { TargetOption } from "@/components/admin/coupons/coupon-target-picker";
import { BackBar } from "@/components/admin/crumbs";
import { t } from "@/i18n";
import { requireStaffPage } from "@/server/auth/page";
import { getDb, type Conn } from "@/server/db/client";
import { listProducts } from "@/server/services/products";
import { listCategoryTree } from "@/server/services/taxonomy";

export const metadata: Metadata = { title: t("admin.coupons.newTitle") };

function loadCouponTargetLookups(db: Conn): { categories: TargetOption[]; products: TargetOption[] } {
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
  return { categories, products };
}

export default async function NewCouponPage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const staff = await requireStaffPage();
  if (!can(staff, "marketing.coupons")) return <NoAccess />;

  const { categories, products } = loadCouponTargetLookups(getDb());
  const listHref = couponListPath((await searchParams).from);

  return (
    <>
      <BackBar
        href={listHref}
        label={t("admin.coupons.back")}
      />
      <PageHeader title={t("admin.coupons.newTitle")} description={t("admin.coupons.subtitle")} />
      <CouponForm categories={categories} products={products} listHref={listHref} />
    </>
  );
}

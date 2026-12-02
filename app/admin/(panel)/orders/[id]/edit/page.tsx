import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/admin/admin-shell";
import { BackBar } from "@/components/admin/crumbs";
import { loadAdminOrder } from "@/components/admin/orders/load-order";
import { OrderEditor } from "@/components/admin/orders/order-editor";
import { t } from "@/i18n";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { listStoreCities } from "@/server/services/orders";

export const metadata: Metadata = { title: "Edit order" };

// FR-A3.4: change items, address or notes before the order ships.
export default async function EditOrderPage({ params }: { params: Promise<{ id: string }> }) {
  await requireStaffPage();
  const order = loadAdminOrder((await params).id);
  if (!order.canEdit) redirect(`/admin/orders/${order.id}`);
  const cities = listStoreCities(getDb()).cities.map((c) => ({ id: c.id, name: c.name }));
  return (
    <>
      <BackBar
        href={`/admin/orders/${order.id}`}
        label={t("adminOrders.ui.edit.back")}
        crumbs={[
          { label: t("adminOrders.ui.title"), href: "/admin/orders" },
          { label: order.orderNumber, href: `/admin/orders/${order.id}` },
          { label: t("adminOrders.ui.edit.crumb") },
        ]}
      />
      <PageHeader title={t("adminOrders.ui.edit.title", { number: order.orderNumber })} description={t("adminOrders.ui.edit.description")} />
      <OrderEditor key={order.updatedAt} order={order} cities={cities} />
    </>
  );
}

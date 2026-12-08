import { can } from "@/shared/permissions";
import { NoAccess } from "@/components/admin/admin-shell";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BackBar } from "@/components/admin/crumbs";
import { loadAdminOrder } from "@/components/admin/orders/load-order";
import { loadAdminReturn } from "@/components/admin/returns/load-return";
import { ReplacementForm } from "@/components/admin/returns/replacement-form";
import { t } from "@/i18n";
import { requireStaffPage } from "@/server/auth/page";

export const metadata: Metadata = { title: "Create replacement order" };

// D5: Rs. 0 replacement order for an approved exchange (Stitch "Admin Create Replacement Order").
export default async function ReplacementPage({ params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaffPage();
  if (!can(staff, "returns.manage")) return <NoAccess />;
  const r = loadAdminReturn((await params).id);
  if (!r.canCreateReplacement) redirect(`/admin/returns/${r.id}`);
  const order = loadAdminOrder(String(r.orderId));

  return (
    <>
      <BackBar href={`/admin/returns/${r.id}`} label={t("returns.ui.backToRequest")} />
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">{t("returns.ui.createReplacement")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("returns.ui.replacement.subtitle", { id: r.id, number: r.orderNumber, name: r.customerName })}
        </p>
      </div>
      <ReplacementForm
        returnId={r.id}
        orderNumber={r.orderNumber}
        customerName={order.customerName}
        phone={order.phone}
        address={[order.addressLine, order.cityName].filter(Boolean).join(", ")}
        returned={r.items.map((i) => ({ key: i.orderItemId, label: `${i.productName}${i.variantLabel ? ` — ${i.variantLabel}` : ""}`, quantity: i.quantity }))}
      />
    </>
  );
}

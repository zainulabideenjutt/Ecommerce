import type { Metadata } from "next";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { PaymentSettingsForm } from "@/components/admin/settings/payment-settings-form";
import { PaymentSummaries } from "@/components/admin/settings/payment-summaries";
import { SettingsNav } from "@/components/admin/settings/settings-nav";
import { t } from "@/i18n";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { listAdminCoupons } from "@/server/services/admin-coupons";
import { getAdminPaymentSettings } from "@/server/services/payment-settings";
import { getDeliverySettings, listAdminCities } from "@/server/services/store-settings";
import { adminCouponListQuerySchema } from "@/shared/coupons";

export const metadata: Metadata = { title: t("admin.settings.payments.title") };

export default async function PaymentSettingsPage() {
  const staff = await requireStaffPage();
  if (staff.role !== "admin") return <NoAccess />;

  const db = getDb();
  const settings = getAdminPaymentSettings(db);
  const delivery = getDeliverySettings(db);
  const codCityCount = listAdminCities(db).filter((city) => city.isActive && city.codEnabled).length;
  const { coupons } = listAdminCoupons(db, adminCouponListQuerySchema.parse({}));
  const methodCount = [settings.cod.enabled, settings.jazzcash.enabled, settings.easypaisa.enabled].filter(Boolean).length;

  return (
    <>
      <PageHeader
        kicker="Settings & operations"
        title={t("admin.settings.payments.title")}
        description={t("admin.settings.payments.description")}
        action={
          <span className="inline-flex items-center gap-2 rounded-full bg-surface-mid px-4 py-1.5 text-xs font-medium text-muted-foreground">
            <span aria-hidden className="size-2 rounded-full bg-brand" />
            {methodCount === 1 ? "1 payment method on" : `${methodCount} payment methods on`} · PKT
          </span>
        }
      />
      <SettingsNav current="payments" />
      <PaymentSettingsForm
        initial={settings}
        openParcelText={delivery.openParcelText}
        summaries={<PaymentSummaries delivery={delivery} codCityCount={codCityCount} coupons={coupons.slice(0, 5)} />}
      />
    </>
  );
}

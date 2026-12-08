import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { SettingsNav } from "@/components/admin/settings/settings-nav";
import { t } from "@/i18n";
import { requireStaffPage } from "@/server/auth/page";

// One header and tab bar for every settings section. A layout keeps them mounted while the
// admin switches tabs, so only the content below changes. Don't add settings/loading.tsx above this
// group: vinext then rebuilds the header and tabs on every switch.
export default async function SettingsTabsLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const staff = await requireStaffPage();
  if (staff.role !== "admin") return <NoAccess />;
  return (
    <>
      <PageHeader title={t("settings.tabs.title")} description={t("settings.tabs.description")} />
      <SettingsNav />
      {children}
    </>
  );
}

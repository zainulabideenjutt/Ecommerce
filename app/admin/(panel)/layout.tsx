import { AdminShell } from "@/components/admin/admin-shell";
import { CurrencyFormatSync } from "@/components/store/content/currency-format";
import { TooltipProvider } from "@/components/ui/tooltip";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { getPublicStoreConfig } from "@/server/services/store-config";

// Every admin page needs a signed-in Admin or Staff; the API enforces the same rule.
export const dynamic = "force-dynamic";

export default async function AdminPanelLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const staff = await requireStaffPage();
  const { store } = getPublicStoreConfig(getDb());
  return (
    <TooltipProvider>
      <CurrencyFormatSync format={store.currencyFormat} />
      <AdminShell staff={staff}>{children}</AdminShell>
    </TooltipProvider>
  );
}

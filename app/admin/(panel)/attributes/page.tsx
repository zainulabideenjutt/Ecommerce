import type { Metadata } from "next";
import Link from "next/link";
import Plus from "lucide-react/icons/plus";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { AttributeManager } from "@/components/admin/catalog/attribute-manager";
import { Button } from "@/components/ui/button";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { listAttributes } from "@/server/services/taxonomy";

export const metadata: Metadata = { title: "Sizes & colours" };

// FR-A2.6, FR-4.3: the options products come in (Size, Colour, …).
export default async function AttributesPage() {
  const staff = await requireStaffPage();
  if (staff.role !== "admin") return <NoAccess />;
  return (
    <>
      <PageHeader
        title="Sizes & colours"
        description="The options your products come in. Each product picks from these when you add its variants."
        action={
          <Button asChild>
            <Link href="/admin/attributes/new">
              <Plus />
              Add option type
            </Link>
          </Button>
        }
      />
      <AttributeManager attributes={listAttributes(getDb())} />
    </>
  );
}

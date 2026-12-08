import { can } from "@/shared/permissions";
import type { Metadata } from "next";
import Link from "next/link";
import Plus from "lucide-react/icons/plus";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { AttributeManager } from "@/components/admin/catalog/attribute-manager";
import { SizeGuideList } from "@/components/admin/catalog/size-guide-list";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { listSizeGuides } from "@/server/services/size-guides";
import { listAttributes } from "@/server/services/taxonomy";

export const metadata: Metadata = { title: "Sizes & colours" };

type Tab = "options" | "size-guides";

// FR-A2.6 + FR-A2.7: the options products come in (Size, Colour, …) and the
// size tables shoppers open (FR-4.3), as two tabs of one page.
// Design: Stitch "Admin Sizes & Colours (Dark)".
export default async function AttributesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const staff = await requireStaffPage();
  if (!can(staff, "catalog.attributes")) return <NoAccess />;
  const tab: Tab = (await searchParams).tab === "size-guides" ? "size-guides" : "options";
  const db = getDb();
  const attributes = listAttributes(db);
  const guides = listSizeGuides(db);

  const tabs: Array<{ id: Tab; label: string; count: number; href: string }> = [
    { id: "options", label: "Options", count: attributes.length, href: "/admin/attributes" },
    { id: "size-guides", label: "Size guides", count: guides.length, href: "/admin/attributes?tab=size-guides" },
  ];

  return (
    <>
      <PageHeader
        title="Sizes & colours"
        description="The options shoppers choose on a product, and the size tables they can open."
        action={
          tab === "options" ? (
            <Button asChild>
              <Link href="/admin/attributes/new">
                <Plus />
                Add option type
              </Link>
            </Button>
          ) : (
            <Button asChild>
              <Link href="/admin/size-guides/new">
                <Plus />
                New size guide
              </Link>
            </Button>
          )
        }
      />

      <nav aria-label="Sizes & colours sections" className="mb-6 flex gap-6 border-b">
        {tabs.map((t) => {
          const active = t.id === tab;
          return (
            <Link
              key={t.id}
              href={t.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "-mb-px inline-flex min-h-11 items-center gap-2 border-b-2 text-sm font-medium transition-colors",
                active ? "border-brand text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {t.label}
              <Badge variant="outline" className="tabular-nums">
                {t.count}
              </Badge>
            </Link>
          );
        })}
      </nav>

      {tab === "options" ? <AttributeManager attributes={attributes} sizeGuideCount={guides.length} /> : <SizeGuideList guides={guides} />}
    </>
  );
}

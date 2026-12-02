import type { Metadata } from "next";
import Link from "next/link";
import ArrowRight from "lucide-react/icons/arrow-right";
import FolderTree from "lucide-react/icons/folder-tree";
import Package from "lucide-react/icons/package";
import PackageMinus from "lucide-react/icons/package-minus";
import Users from "lucide-react/icons/users";
import type { ComponentType } from "react";
import { PageHeader } from "@/components/admin/admin-shell";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { requireStaffPage } from "@/server/auth/page";

export const metadata: Metadata = { title: "Dashboard" };

type Tile = { title: string; description: string; icon: ComponentType<{ className?: string }>; tint: string; links: Array<{ href: string; label: string }> };

// Sales cards, pending orders and low stock figures arrive with the dashboard in Phase 9.
export default async function AdminDashboardPage() {
  const staff = await requireStaffPage();
  const firstName = staff.name.split(" ")[0];
  const tiles: Tile[] =
    staff.role === "admin"
      ? [
          {
            title: "Products",
            icon: Package,
            tint: "bg-brand-soft text-brand-soft-foreground",
            description: "Add products with sizes, colours and photos, and keep stock up to date.",
            links: [
              { href: "/admin/products", label: "Manage products" },
              { href: "/admin/inventory", label: "View low stock" },
            ],
          },
          {
            title: "Catalog setup",
            icon: FolderTree,
            tint: "bg-info-soft text-info-soft-foreground",
            description: "Categories, brands, and the sizes and colours your products come in.",
            links: [
              { href: "/admin/categories", label: "Categories" },
              { href: "/admin/attributes", label: "Sizes & colours" },
            ],
          },
          {
            title: "Your team",
            icon: Users,
            tint: "bg-highlight-soft text-highlight-soft-foreground",
            description: "Add staff who process orders, and see who changed what.",
            links: [
              { href: "/admin/users", label: "Manage team" },
              { href: "/admin/activity", label: "View activity log" },
            ],
          },
        ]
      : [
          {
            title: "Stock",
            icon: PackageMinus,
            tint: "bg-warning-soft text-warning-soft-foreground",
            description: "See which sizes and colours are running low.",
            links: [{ href: "/admin/inventory", label: "View low stock" }],
          },
        ];
  return (
    <>
      <PageHeader title={`Welcome, ${firstName}`} description="Orders arrive in a later update. Start with your catalog." />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {tiles.map((tile) => (
          <Card key={tile.title}>
            <CardHeader>
              <span className={`mb-2 flex size-9 items-center justify-center rounded-lg ${tile.tint}`}>
                <tile.icon aria-hidden className="size-4.5" />
              </span>
              <CardTitle>
                <h2>{tile.title}</h2>
              </CardTitle>
              <CardDescription>{tile.description}</CardDescription>
            </CardHeader>
            <CardFooter className="mt-auto flex flex-wrap gap-2 border-t-0 bg-transparent pt-0">
              {tile.links.map((link, i) => (
                <Button key={link.href} size="sm" variant={i === 0 ? "default" : "outline"} asChild>
                  <Link href={link.href}>
                    {link.label}
                    {i === 0 ? <ArrowRight /> : null}
                  </Link>
                </Button>
              ))}
            </CardFooter>
          </Card>
        ))}
      </div>
    </>
  );
}

import ArrowLeft from "lucide-react/icons/arrow-left";
import Link from "next/link";
import { Fragment } from "react";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// "Products / Add product" above a page title.
export function Crumbs({ items, className }: { items: Array<{ label: string; href?: string }>; className?: string }) {
  return (
    <Breadcrumb className={cn("mb-3", className)}>
      <BreadcrumbList>
        {items.map((item, i) => (
          <Fragment key={item.label}>
            {i > 0 ? <BreadcrumbSeparator /> : null}
            <BreadcrumbItem>
              {item.href ? (
                <BreadcrumbLink asChild>
                  <Link href={item.href} className="inline-flex min-h-11 items-center lg:min-h-0">
                    {item.label}
                  </Link>
                </BreadcrumbLink>
              ) : (
                <BreadcrumbPage className="max-w-[16rem] truncate">{item.label}</BreadcrumbPage>
              )}
            </BreadcrumbItem>
          </Fragment>
        ))}
      </BreadcrumbList>
    </Breadcrumb>
  );
}

// Consistent top bar for all admin add/edit pages: clear Back button + breadcrumb trail.
export function BackBar({
  href,
  label,
  crumbs,
}: {
  href: string;
  label: string;
  crumbs: Array<{ label: string; href?: string }>;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <Button variant="outline" size="sm" asChild>
        <Link href={href}>
          <ArrowLeft aria-hidden />
          {label}
        </Link>
      </Button>
      <Crumbs items={crumbs} className="mb-0" />
    </div>
  );
}

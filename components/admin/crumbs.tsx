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

// Consistent top of every admin add/edit page: a clear Back link (the header bar has the trail).
export function BackBar({ href, label }: { href: string; label: string }) {
  return (
    <div className="mb-3">
      <Link
        href={href}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-md text-sm font-semibold text-brand underline-offset-4 hover:underline lg:min-h-0"
      >
        <ArrowLeft aria-hidden className="size-4" />
        {label}
      </Link>
    </div>
  );
}

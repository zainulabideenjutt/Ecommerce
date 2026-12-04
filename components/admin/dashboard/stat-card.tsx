import Link from "next/link";
import ArrowRight from "lucide-react/icons/arrow-right";
import type { ComponentType, ReactNode } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

// One dashboard figure: label, big value, optional hint and link.
export function StatCard({
  label,
  value,
  testId,
  icon: Icon,
  tint,
  tone = "default",
  hint,
  link,
}: {
  label: string;
  value: ReactNode;
  testId: string;
  icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  tint: string;
  tone?: "default" | "warning" | "muted";
  hint?: ReactNode;
  link?: { href: string; label: string };
}) {
  return (
    <Card
      className={cn(
        "gap-3",
        tone === "warning" && "bg-warning-soft/50 text-warning-soft-foreground",
        tone === "muted" && "bg-surface",
      )}
    >
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <CardDescription>
            <h2 className={cn(tone !== "default" && "font-semibold text-warning-soft-foreground")}>{label}</h2>
          </CardDescription>
          <CardTitle className="mt-2 text-3xl font-semibold tracking-tight tabular-nums" data-testid={testId}>
            {value}
          </CardTitle>
        </div>
        <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", tint)}>
          <Icon aria-hidden className="size-4.5" />
        </span>
      </CardHeader>
      {hint || link ? (
        <CardContent className="mt-auto flex flex-col items-start gap-1 text-sm text-muted-foreground">
          {hint ? <p>{hint}</p> : null}
          {link ? (
            <Link
              href={link.href}
              className={cn(
                tone === "default" ? "text-brand" : "text-warning-soft-foreground",
                "-mx-1 inline-flex min-h-11 items-center gap-1.5 rounded-md px-1 font-semibold underline-offset-4 hover:underline lg:min-h-8",
              )}
            >
              {link.label}
              <ArrowRight aria-hidden className="size-4" />
            </Link>
          ) : null}
        </CardContent>
      ) : null}
    </Card>
  );
}

export function DashboardPageSkeleton() {
  return (
    <div role="status" aria-label="Loading dashboard" className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8 w-44" />
        <Skeleton className="h-4 w-64 max-w-full" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <Card key={i} className="gap-3">
            <CardHeader className="gap-2">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-7 w-24" />
            </CardHeader>
            <CardContent>
              <Skeleton className="h-4 w-36" />
            </CardContent>
          </Card>
        ))}
      </div>
      <Card>
        <CardHeader className="gap-2">
          <Skeleton className="h-5 w-48" />
          <Skeleton className="h-4 w-32" />
        </CardHeader>
        <CardContent>
          <Skeleton className="h-56 w-full rounded-lg sm:h-64" />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <Skeleton className="h-5 w-36" />
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-12 w-full rounded-lg" />
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

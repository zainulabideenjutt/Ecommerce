import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";

/** Heading of one settings section; the page's h1 and tabs live in the settings layout. */
export function SettingsSectionHeader({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
      <div className="min-w-0">
        <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
        <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>
      </div>
      {action ? <div className="flex min-w-0 flex-wrap gap-2 lg:shrink-0">{action}</div> : null}
    </div>
  );
}

/** Loading state for the area under the tabs only. */
export function SettingsSectionSkeleton({ blocks = 3 }: { blocks?: number }) {
  return (
    <div className="flex flex-col gap-5" aria-hidden>
      <div className="flex flex-col gap-2">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </div>
      {Array.from({ length: blocks }, (_, i) => (
        <Skeleton key={i} className="h-32 w-full rounded-xl" />
      ))}
    </div>
  );
}

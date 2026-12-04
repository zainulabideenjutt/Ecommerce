import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

// loading.tsx skeletons for the pending queue and the order detail page.

function HeaderSkeleton({ back = false }: { back?: boolean }) {
  return (
    <div className="mb-6 flex flex-col gap-4">
      {back ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Skeleton className="h-11 w-40 rounded-lg lg:h-8" />
          <Skeleton className="h-4 w-36" />
        </div>
      ) : null}
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8 w-56 max-w-full" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </div>
    </div>
  );
}

export function OrderQueueSkeleton() {
  return (
    <div role="status" aria-label="Loading" className="flex flex-col">
      <HeaderSkeleton />
      <Skeleton className="mb-4 h-11 w-72 max-w-full rounded-lg lg:h-9" />
      <div className="grid gap-3 md:grid-cols-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="flex flex-col gap-3 rounded-xl bg-card shadow-card p-4">
            <div className="flex justify-between gap-2">
              <div className="flex flex-col gap-1.5">
                <Skeleton className="h-5 w-28" />
                <Skeleton className="h-3.5 w-24" />
              </div>
              <Skeleton className="h-5 w-20" />
            </div>
            <Skeleton className="h-4 w-40 max-w-full" />
            <Skeleton className="h-4 w-52 max-w-full" />
            <div className="flex flex-wrap gap-2">
              <Skeleton className="h-11 w-20 rounded-lg lg:h-8" />
              <Skeleton className="h-11 w-24 rounded-lg lg:h-8" />
              <Skeleton className="ml-auto h-11 w-24 rounded-lg lg:h-8" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function CardSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <Card>
      <CardHeader>
        <Skeleton className="h-5 w-32" />
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="flex items-center gap-3">
            <Skeleton className="size-11 shrink-0 rounded-md" />
            <div className="flex flex-1 flex-col gap-1.5">
              <Skeleton className="h-4 w-40 max-w-full" />
              <Skeleton className="h-3.5 w-24" />
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

export function OrderDetailSkeleton() {
  return (
    <div role="status" aria-label="Loading order" className="flex flex-col">
      <HeaderSkeleton back />
      <Skeleton className="mb-6 h-16 w-full rounded-xl" />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-6 lg:col-span-2">
          <CardSkeleton rows={3} />
          <CardSkeleton rows={3} />
        </div>
        <div className="flex flex-col gap-6">
          <CardSkeleton rows={2} />
          <CardSkeleton rows={2} />
        </div>
      </div>
    </div>
  );
}

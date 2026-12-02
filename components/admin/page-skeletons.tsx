import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

function PageHeaderSkeleton({ withAction = true }: { withAction?: boolean }) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8 w-44" />
        <Skeleton className="h-4 w-64 max-w-full" />
      </div>
      {withAction ? <Skeleton className="h-11 w-36 rounded-lg lg:h-9" /> : null}
    </div>
  );
}

export function DashboardSkeleton() {
  return (
    <div role="status" aria-label="Loading dashboard" className="flex flex-col gap-6">
      <PageHeaderSkeleton withAction={false} />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <Card key={i}>
            <CardHeader className="gap-2">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-7 w-20" />
            </CardHeader>
            <CardContent>
              <Skeleton className="h-4 w-44" />
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}

export function TablePageSkeleton({
  withSearch = false,
  withAction = true,
  rows = 5,
}: {
  withSearch?: boolean;
  withAction?: boolean;
  rows?: number;
}) {
  return (
    <div role="status" aria-label="Loading" className="flex flex-col">
      <PageHeaderSkeleton withAction={withAction} />
      {withSearch ? (
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <Skeleton className="h-11 w-full rounded-lg sm:max-w-sm lg:h-9" />
          <Skeleton className="h-10 w-64 max-w-full rounded-lg lg:h-9" />
        </div>
      ) : null}
      <div className="hidden overflow-hidden rounded-xl border bg-card lg:block">
        <div className="flex items-center gap-6 border-b bg-muted/40 px-4 py-3">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-4 w-20" />
          <Skeleton className="ml-auto h-4 w-16" />
        </div>
        <div className="divide-y">
          {Array.from({ length: rows }).map((_, i) => (
            <div key={i} className="flex items-center gap-4 px-4 py-3.5">
              <Skeleton className="size-11 shrink-0 rounded-md" />
              <div className="flex flex-1 flex-col gap-1.5">
                <Skeleton className="h-4 w-48 max-w-full" />
                <Skeleton className="h-3.5 w-32 max-w-full" />
              </div>
              <Skeleton className="h-6 w-20 rounded-full" />
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-8 w-20 rounded-md" />
            </div>
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-3 lg:hidden">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="flex items-center gap-3 rounded-xl border bg-card p-4">
            <Skeleton className="size-12 shrink-0 rounded-lg" />
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <Skeleton className="h-4 w-40 max-w-full" />
              <Skeleton className="h-3.5 w-28 max-w-full" />
              <div className="flex gap-2">
                <Skeleton className="h-5 w-16 rounded-full" />
                <Skeleton className="h-5 w-20 rounded-full" />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function ListPageSkeleton({ rows = 5, withAction = true }: { rows?: number; withAction?: boolean }) {
  return (
    <div role="status" aria-label="Loading" className="flex flex-col">
      <PageHeaderSkeleton withAction={withAction} />
      <div className="divide-y rounded-xl border bg-card px-4">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="flex items-center gap-3 py-3.5">
            <Skeleton className="size-12 shrink-0 rounded-lg" />
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <Skeleton className="h-4 w-40 max-w-full" />
              <Skeleton className="h-3.5 w-28 max-w-full" />
            </div>
            <Skeleton className="h-9 w-20 rounded-md" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function FormPageSkeleton({ fields = 4 }: { fields?: number }) {
  return (
    <div role="status" aria-label="Loading form" className="flex flex-col gap-6">
      <div>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <Skeleton className="h-11 w-40 rounded-lg lg:h-8" />
          <Skeleton className="h-4 w-36" />
        </div>
        <PageHeaderSkeleton withAction={false} />
      </div>
      <Card>
        <CardHeader className="gap-2">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-4 w-56 max-w-full" />
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {Array.from({ length: fields }).map((_, i) => (
            <div key={i} className="flex flex-col gap-2">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-11 w-full rounded-lg lg:h-9" />
            </div>
          ))}
          <div className="flex justify-end gap-2 pt-2">
            <Skeleton className="h-11 w-24 rounded-lg lg:h-9" />
            <Skeleton className="h-11 w-32 rounded-lg lg:h-9" />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export function ProductEditorSkeleton({ withPhotos = false }: { withPhotos?: boolean }) {
  return (
    <div role="status" aria-label="Loading product" className="flex flex-col gap-6">
      <div>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <Skeleton className="h-11 w-36 rounded-lg lg:h-8" />
          <Skeleton className="h-4 w-40" />
        </div>
        <PageHeaderSkeleton withAction={withPhotos} />
      </div>
      {withPhotos ? (
        <Card>
          <CardHeader className="gap-2">
            <Skeleton className="h-5 w-24" />
            <Skeleton className="h-4 w-52" />
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="aspect-[4/5] w-full rounded-lg" />
              ))}
            </div>
          </CardContent>
        </Card>
      ) : null}
      {[0, 1, 2].map((i) => (
        <Card key={i}>
          <CardHeader className="gap-2">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-4 w-64 max-w-full" />
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-11 w-full rounded-lg lg:h-9" />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-2">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-11 w-full rounded-lg lg:h-9" />
              </div>
              <div className="flex flex-col gap-2">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-11 w-full rounded-lg lg:h-9" />
              </div>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

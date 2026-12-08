import { Skeleton } from "@/components/ui/skeleton";

export default function InventoryLoading() {
  return (
    <div role="status" aria-label="Loading" className="flex flex-col gap-4">
      <div className="mb-2 flex flex-col gap-2">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </div>
      <div className="grid grid-cols-3 gap-2 sm:gap-4 xl:grid-cols-4">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-20 rounded-xl sm:h-24" />
        ))}
        <Skeleton className="col-span-3 h-22 rounded-xl xl:col-span-1 xl:h-24" />
      </div>
      <div className="grid grid-cols-2 gap-2 rounded-xl bg-card p-3 shadow-card xl:flex">
        <Skeleton className="col-span-2 h-11 rounded-lg lg:h-9 xl:flex-1" />
        <Skeleton className="h-11 rounded-lg lg:h-9 xl:w-48" />
        <Skeleton className="h-11 rounded-lg lg:h-9 xl:w-36" />
        <Skeleton className="h-11 rounded-lg lg:h-9 xl:w-40" />
        <Skeleton className="h-11 rounded-lg lg:h-9 xl:w-24" />
      </div>
      <div className="flex flex-col gap-2.5 lg:gap-0 lg:overflow-hidden lg:rounded-xl lg:bg-card lg:shadow-card">
        <Skeleton className="hidden h-12 rounded-none lg:block" />
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="flex items-center gap-3 rounded-xl bg-card p-3 shadow-card lg:rounded-none lg:border-t lg:shadow-none">
            <Skeleton className="aspect-[4/5] w-11 shrink-0 rounded-lg" />
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <Skeleton className="h-4 w-48 max-w-full" />
              <Skeleton className="h-3.5 w-28" />
            </div>
            <Skeleton className="h-5 w-16 rounded-full" />
            <Skeleton className="h-11 w-24 rounded-lg lg:h-8" />
          </div>
        ))}
      </div>
    </div>
  );
}

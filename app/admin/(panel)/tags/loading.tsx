import { Skeleton } from "@/components/ui/skeleton";

export default function TagsLoading() {
  return (
    <div role="status" aria-label="Loading" className="flex flex-col gap-4">
      <div className="mb-2 flex flex-col gap-2">
        <Skeleton className="h-8 w-32" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <div className="grid grid-cols-3 gap-2 sm:gap-4">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-19 rounded-xl sm:h-20" />
        ))}
      </div>
      <div className="flex flex-col gap-2 rounded-xl bg-card p-3 shadow-card sm:flex-row sm:p-4">
        <Skeleton className="h-11 flex-1 rounded-lg lg:h-9" />
        <Skeleton className="h-11 rounded-lg sm:w-28 lg:h-9" />
      </div>
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        <Skeleton className="h-11 rounded-lg sm:w-64 lg:h-9" />
        <Skeleton className="h-13 rounded-lg sm:w-52 lg:h-10" />
        <Skeleton className="h-11 rounded-lg sm:ml-auto sm:w-44 lg:h-9" />
      </div>
      <div className="flex flex-col gap-2.5 lg:gap-0 lg:overflow-hidden lg:rounded-xl lg:bg-card lg:shadow-card">
        <Skeleton className="hidden h-12 rounded-none lg:block" />
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="flex items-center gap-4 rounded-xl bg-card p-3 shadow-card lg:rounded-none lg:border-t lg:px-4 lg:shadow-none">
            <div className="flex flex-1 flex-col gap-1.5">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-3.5 w-24" />
            </div>
            <Skeleton className="h-5 w-20 rounded-full" />
            <Skeleton className="size-11 rounded-lg lg:size-9" />
            <Skeleton className="size-11 rounded-lg lg:size-9" />
          </div>
        ))}
      </div>
    </div>
  );
}

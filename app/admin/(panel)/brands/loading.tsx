import { Skeleton } from "@/components/ui/skeleton";

export default function BrandsLoading() {
  return (
    <div role="status" aria-label="Loading" className="flex flex-col gap-4">
      <div className="mb-2 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-col gap-2">
          <Skeleton className="h-8 w-32" />
          <Skeleton className="h-4 w-80 max-w-full" />
        </div>
        <Skeleton className="h-11 w-32 rounded-lg lg:h-9" />
      </div>
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        <Skeleton className="h-11 rounded-lg sm:w-72 lg:h-9" />
        <Skeleton className="h-13 rounded-lg sm:w-72 lg:h-10" />
        <Skeleton className="h-11 rounded-lg sm:ml-auto sm:w-44 lg:h-9" />
      </div>
      <div className="grid gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="overflow-hidden rounded-xl bg-card shadow-card">
            <Skeleton className="h-32 rounded-none" />
            <div className="flex flex-col gap-2 p-4">
              <Skeleton className="h-5 w-28" />
              <Skeleton className="h-3.5 w-40 max-w-full" />
            </div>
            <div className="flex justify-between border-t px-2 py-1.5">
              <Skeleton className="h-11 w-14 rounded-lg lg:h-8" />
              <Skeleton className="h-11 w-24 rounded-lg lg:h-8" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

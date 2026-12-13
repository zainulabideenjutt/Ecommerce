import { Skeleton } from "@/components/ui/skeleton";

export default function SearchLoading() {
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 sm:px-6 lg:py-8">
      {/* Breadcrumb skeleton */}
      <div className="flex items-center gap-2">
        <Skeleton className="h-4 w-12" />
        <Skeleton className="h-4 w-3" />
        <Skeleton className="h-4 w-16" />
      </div>

      {/* Heading skeleton */}
      <Skeleton className="h-8 w-56 sm:h-9 sm:w-72" />

      {/* Search bar skeleton */}
      <div className="flex w-full max-w-2xl items-center gap-2">
        <Skeleton className="h-11 flex-1 rounded-lg lg:h-9" />
        <Skeleton className="h-11 w-24 shrink-0 rounded-lg lg:h-9" />
      </div>

      {/* Toolbar skeleton */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-y py-3">
        <div className="flex items-center gap-2.5">
          <Skeleton className="h-11 w-24 rounded-lg lg:hidden" />
          <Skeleton className="h-4 w-36" />
        </div>
        <Skeleton className="h-11 w-44 rounded-lg lg:h-9" />
      </div>

      {/* Sidebar + 2/3/4-column product grid skeleton */}
      <div className="flex items-start gap-6 lg:gap-8">
        <aside className="hidden w-64 shrink-0 flex-col gap-5 rounded-xl bg-card shadow-card p-4 lg:flex">
          <div className="flex flex-col gap-2.5">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-7 w-full" />
            <Skeleton className="h-7 w-5/6" />
            <Skeleton className="h-7 w-2/3" />
          </div>
          <div className="flex flex-col gap-2.5 border-t pt-4">
            <Skeleton className="h-4 w-20" />
            <div className="grid grid-cols-2 gap-2">
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
            </div>
            <Skeleton className="h-8 w-full" />
          </div>
          <div className="flex flex-col gap-2.5 border-t pt-4">
            <Skeleton className="h-4 w-16" />
            <div className="flex flex-wrap gap-2">
              <Skeleton className="h-9 w-12" />
              <Skeleton className="h-9 w-12" />
              <Skeleton className="h-9 w-12" />
              <Skeleton className="h-9 w-12" />
            </div>
          </div>
        </aside>

        <div className="grid min-w-0 flex-1 grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 lg:gap-5">
          {Array.from({ length: 8 }, (_, index) => (
            <div key={index} className="flex flex-col gap-2.5">
              <Skeleton className="aspect-square w-full rounded-xl" />
              <Skeleton className="h-3.5 w-1/2" />
              <Skeleton className="h-4 w-5/6" />
              <Skeleton className="h-4 w-1/3" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

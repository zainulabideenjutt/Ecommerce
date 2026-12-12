import { Skeleton } from "@/components/ui/skeleton";

// Same shape as the page: title, tabs, search and rating filter, then review cards.
export default function ReviewsLoading() {
  return (
    <div role="status" aria-label="Loading" className="flex flex-col">
      <div className="mb-6 flex flex-col gap-2">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </div>
      <Skeleton className="mb-5 h-11 w-80 max-w-full rounded-lg lg:h-10" />
      <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:justify-between">
        <Skeleton className="h-11 w-full rounded-lg lg:h-9 lg:max-w-md" />
        <Skeleton className="h-11 w-full rounded-lg lg:h-9 lg:w-44" />
      </div>
      <div className="flex flex-col gap-4">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-44 w-full rounded-xl" />
        ))}
      </div>
    </div>
  );
}

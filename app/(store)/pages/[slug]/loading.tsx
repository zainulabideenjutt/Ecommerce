import { Skeleton } from "@/components/ui/skeleton";

export default function StaticPageLoading() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:py-12" aria-busy="true">
      <Skeleton className="mb-4 h-9 w-64" />
      <div className="space-y-3">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-11/12" />
        <Skeleton className="h-4 w-4/5" />
        <Skeleton className="mt-6 h-6 w-48" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-5/6" />
      </div>
    </div>
  );
}

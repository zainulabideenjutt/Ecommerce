import { Skeleton } from "@/components/ui/skeleton";

export default function ReturnRequestLoading() {
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-4 px-4 py-6 sm:px-6 lg:py-10" aria-hidden>
      <Skeleton className="h-11 w-36" />
      <Skeleton className="h-4 w-48" />
      <Skeleton className="h-9 w-72 max-w-full" />
      <Skeleton className="h-16 w-full" />
      <Skeleton className="h-20 w-full rounded-xl" />
      <Skeleton className="h-20 w-full rounded-xl" />
      <Skeleton className="h-40 w-full rounded-xl" />
    </div>
  );
}

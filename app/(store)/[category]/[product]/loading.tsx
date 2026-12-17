import { Skeleton } from "@/components/ui/skeleton";

export default function ProductDetailLoading() {
  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-6 lg:px-12 lg:py-10" aria-busy="true">
      <Skeleton className="mb-6 h-4 w-56" />
      <div className="grid gap-8 lg:grid-cols-12 lg:gap-12">
        <div className="flex flex-col gap-3 lg:col-span-7 lg:grid lg:grid-cols-[5rem_minmax(0,1fr)] lg:gap-4">
          <Skeleton className="aspect-square w-full rounded-xl lg:order-2" />
          <div className="flex gap-2 lg:order-1 lg:flex-col lg:gap-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="aspect-square w-14 shrink-0 rounded-lg lg:w-full" />
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-5 lg:col-span-5">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-8 w-4/5" />
          <Skeleton className="h-7 w-36" />
          <Skeleton className="h-24 w-full rounded-xl" />
          <div className="flex gap-3">
            <Skeleton className="h-12 flex-1 rounded-xl" />
            <Skeleton className="h-12 w-12 rounded-xl" />
          </div>
          <Skeleton className="h-32 w-full rounded-xl" />
        </div>
      </div>
    </div>
  );
}

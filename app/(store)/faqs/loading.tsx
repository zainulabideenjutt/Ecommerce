import { PageShellSkeleton } from "@/components/store/orders/order-parts";
import { Skeleton } from "@/components/ui/skeleton";

export default function FaqsLoading() {
  return (
    <PageShellSkeleton>
      <div className="flex max-w-3xl flex-col divide-y rounded-xl bg-card shadow-card px-4">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="flex items-center justify-between gap-4 py-4">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="size-4" />
          </div>
        ))}
      </div>
    </PageShellSkeleton>
  );
}

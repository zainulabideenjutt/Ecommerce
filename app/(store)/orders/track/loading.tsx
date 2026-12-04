import { PageShellSkeleton } from "@/components/store/orders/order-parts";
import { Skeleton } from "@/components/ui/skeleton";

export default function TrackOrderLoading() {
  return (
    <PageShellSkeleton>
      <div className="mx-auto flex w-full max-w-lg flex-col gap-5 rounded-xl bg-card shadow-card p-4 sm:p-6">
        {[0, 1].map((i) => (
          <div key={i} className="flex flex-col gap-2">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-11 w-full lg:h-9" />
          </div>
        ))}
        <Skeleton className="h-12 w-full lg:h-10" />
      </div>
    </PageShellSkeleton>
  );
}

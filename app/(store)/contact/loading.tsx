import { PageShellSkeleton } from "@/components/store/orders/order-parts";
import { Skeleton } from "@/components/ui/skeleton";

export default function ContactLoading() {
  return (
    <PageShellSkeleton>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex flex-col gap-5 rounded-xl bg-card shadow-card p-4 sm:p-6">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex flex-col gap-2">
              <Skeleton className="h-4 w-28" />
              <Skeleton className={i === 3 ? "h-28 w-full" : "h-11 w-full lg:h-9"} />
            </div>
          ))}
          <Skeleton className="h-12 w-40 lg:h-10" />
        </div>
        <Skeleton className="h-48 w-full rounded-xl" />
      </div>
    </PageShellSkeleton>
  );
}

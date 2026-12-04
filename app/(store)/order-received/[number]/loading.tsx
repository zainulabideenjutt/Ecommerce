import { PageShellSkeleton } from "@/components/store/orders/order-parts";
import { Skeleton } from "@/components/ui/skeleton";

export default function OrderReceivedLoading() {
  return (
    <PageShellSkeleton>
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
        <div className="flex flex-col items-center gap-3 rounded-xl bg-card shadow-card px-5 py-8">
          <Skeleton className="size-14 rounded-full" />
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-10 w-full max-w-md" />
        </div>
        <div className="flex flex-col gap-3 rounded-xl bg-card shadow-card p-5">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-full" />
        </div>
      </div>
    </PageShellSkeleton>
  );
}

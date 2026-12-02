import { PageShellSkeleton } from "@/components/store/orders/order-parts";
import { RecentOrdersSkeleton } from "@/components/store/orders/recent-orders";

export default function RecentOrdersLoading() {
  return (
    <PageShellSkeleton>
      <RecentOrdersSkeleton />
    </PageShellSkeleton>
  );
}

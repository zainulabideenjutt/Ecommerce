import { OrderDetailSkeleton } from "@/components/store/orders/order-detail";
import { PageShellSkeleton } from "@/components/store/orders/order-parts";

export default function OrderDetailLoading() {
  return (
    <PageShellSkeleton>
      <OrderDetailSkeleton />
    </PageShellSkeleton>
  );
}

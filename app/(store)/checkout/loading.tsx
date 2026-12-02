import { CheckoutSkeleton } from "@/components/store/checkout/checkout-page";
import { PageShellSkeleton } from "@/components/store/orders/order-parts";

export default function CheckoutLoading() {
  return (
    <PageShellSkeleton>
      <CheckoutSkeleton />
    </PageShellSkeleton>
  );
}

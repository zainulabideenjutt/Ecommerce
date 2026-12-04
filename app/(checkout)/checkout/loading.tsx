import { CheckoutShell, CheckoutSkeleton } from "@/components/store/checkout/checkout-page";
import { Skeleton } from "@/components/ui/skeleton";

export default function CheckoutLoading() {
  return (
    <CheckoutShell>
      <Skeleton className="h-8 w-40 sm:h-9" aria-hidden />
      <CheckoutSkeleton />
    </CheckoutShell>
  );
}

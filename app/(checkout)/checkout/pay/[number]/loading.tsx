import { CheckoutShell } from "@/components/store/checkout/checkout-page";
import { Skeleton } from "@/components/ui/skeleton";

export default function PayOrderLoading() {
  return (
    <CheckoutShell>
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 rounded-xl bg-card shadow-card p-6 sm:p-8" aria-hidden>
        <div className="flex items-center justify-between">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-5 w-20" />
        </div>
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-20 w-full rounded-xl" />
        <Skeleton className="h-32 w-full rounded-xl" />
        <div className="flex gap-3">
          <Skeleton className="h-11 flex-1" />
          <Skeleton className="h-11 flex-1" />
        </div>
      </div>
    </CheckoutShell>
  );
}

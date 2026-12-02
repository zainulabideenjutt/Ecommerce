import { CartSkeleton } from "@/components/store/cart/cart-page";
import { Skeleton } from "@/components/ui/skeleton";

export default function CartLoading() {
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 sm:px-6 lg:py-8">
      <div className="flex items-center gap-2">
        <Skeleton className="h-4 w-12" />
        <Skeleton className="h-4 w-3" />
        <Skeleton className="h-4 w-10" />
      </div>
      <Skeleton className="h-8 w-48 sm:h-9" />
      <CartSkeleton />
    </div>
  );
}

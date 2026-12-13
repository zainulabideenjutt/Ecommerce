import { Skeleton } from "@/components/ui/skeleton";

export function AuthCardSkeleton() {
  return (
    <div className="px-4 py-8 sm:px-6 sm:py-16" aria-hidden>
      <div className="mx-auto flex w-full max-w-[460px] flex-col gap-6">
        <Skeleton className="h-5 w-28" />
        <div className="flex flex-col items-center gap-2">
          <Skeleton className="h-8 w-56" />
          <Skeleton className="h-4 w-72" />
        </div>
        <div className="flex flex-col gap-5 rounded-2xl bg-card p-5 shadow-card sm:p-8">
          <Skeleton className="h-11 w-full rounded-xl" />
          <Skeleton className="h-11 w-full rounded-lg" />
          <Skeleton className="h-11 w-full rounded-lg" />
          <Skeleton className="h-12 w-full rounded-lg" />
        </div>
      </div>
    </div>
  );
}

// Section skeletons fill only the content column: the account layout keeps the real sidebar on screen.
function SectionSkeleton({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-6" aria-hidden>
      {children}
    </div>
  );
}

export function DashboardSkeleton() {
  return (
    <SectionSkeleton>
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-4 w-48" />
      </div>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-24 w-full rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-56 w-full rounded-xl" />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Skeleton className="h-72 w-full rounded-xl" />
        <Skeleton className="h-72 w-full rounded-xl" />
      </div>
    </SectionSkeleton>
  );
}

export function OrdersListSkeleton() {
  return (
    <SectionSkeleton>
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8 w-44" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </div>
      <div className="flex min-w-0 flex-col gap-4">
        {/* Search and selects, status tabs, then (below lg) Filters and sort */}
        <Skeleton className="h-11 w-full rounded-lg lg:order-2 lg:h-[4.25rem] lg:rounded-xl" />
        <div className="flex gap-2 overflow-hidden py-1 lg:order-1">
          {["w-20", "w-44", "w-32", "w-28", "w-28"].map((width, i) => (
            <Skeleton key={i} className={`h-11 shrink-0 rounded-full lg:h-9 ${width}`} />
          ))}
        </div>
        <div className="flex justify-between gap-3 lg:hidden">
          <Skeleton className="h-11 w-28 rounded-lg" />
          <Skeleton className="h-11 w-36 rounded-lg" />
        </div>
      </div>
      <div className="flex flex-col gap-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-52 w-full rounded-xl lg:h-20" />
        ))}
      </div>
    </SectionSkeleton>
  );
}

export function AddressesSkeleton() {
  return (
    <SectionSkeleton>
      <div className="flex items-center justify-between gap-3">
        <div className="flex flex-col gap-2">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-4 w-64" />
        </div>
        <Skeleton className="h-11 w-32 rounded-lg" />
      </div>
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        {[0, 1].map((i) => (
          <Skeleton key={i} className="h-44 w-full rounded-xl" />
        ))}
      </div>
    </SectionSkeleton>
  );
}

export function ReviewsSkeleton() {
  return (
    <SectionSkeleton>
      <Skeleton className="h-8 w-44" />
      <div className="flex flex-col gap-3">
        <Skeleton className="mb-1 h-6 w-56" />
        <Skeleton className="h-40 w-full rounded-xl sm:h-28" />
        <Skeleton className="h-40 w-full rounded-xl sm:h-28" />
      </div>
      <div className="flex flex-col gap-3">
        <Skeleton className="mb-1 h-6 w-36" />
        <Skeleton className="h-44 w-full rounded-xl" />
      </div>
    </SectionSkeleton>
  );
}

export function WriteReviewSkeleton() {
  return (
    <div className="flex w-full max-w-xl flex-col gap-5" aria-hidden>
      <Skeleton className="h-11 w-40" />
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-28 w-full rounded-xl" />
      <Skeleton className="h-[28rem] w-full rounded-xl" />
      <Skeleton className="h-12 w-full rounded-lg" />
    </div>
  );
}

export function ProfileSkeleton() {
  return (
    <SectionSkeleton>
      <Skeleton className="h-7 w-48" />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Skeleton className="h-80 w-full rounded-xl" />
        <Skeleton className="h-80 w-full rounded-xl" />
      </div>
    </SectionSkeleton>
  );
}

export function WishlistSkeleton() {
  return (
    <div
      aria-hidden
      className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 sm:px-6 lg:px-12 lg:py-8 in-data-account-content:m-0 in-data-account-content:max-w-none in-data-account-content:p-0"
    >
      <Skeleton className="h-8 w-56 sm:h-9" />
      <Skeleton className="h-14 w-full rounded-xl" />
      <div className="grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 sm:gap-x-6 lg:grid-cols-4 lg:gap-y-10 in-data-account-content:lg:grid-cols-3">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex flex-col gap-3">
            <Skeleton className="aspect-square w-full rounded-xl" />
            <Skeleton className="h-3 w-16" />
            <Skeleton className="h-4 w-4/5" />
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-11 w-full rounded-lg" />
          </div>
        ))}
      </div>
    </div>
  );
}

import PackageOpen from "lucide-react/icons/package-open";
import Truck from "lucide-react/icons/truck";

// FR-S.3: the current delivery rule, plus the open-parcel promise (FR-R.1) on wider screens.
export function AnnouncementBar({ deliveryMessage, openParcel }: { deliveryMessage: string; openParcel: string }) {
  return (
    <div className="border-b bg-brand-soft text-brand-soft-foreground">
      <div className="mx-auto flex min-h-9 max-w-7xl items-center justify-center gap-8 px-4 py-1.5 text-xs font-medium sm:px-6">
        <p className="flex items-center gap-2">
          <Truck aria-hidden className="size-4 shrink-0 opacity-80" />
          {deliveryMessage}
        </p>
        <p className="hidden items-center gap-2 md:flex">
          <PackageOpen aria-hidden className="size-4 shrink-0 opacity-80" />
          {openParcel}
        </p>
      </div>
    </div>
  );
}

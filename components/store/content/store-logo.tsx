import { Wordmark } from "@/components/brand/logo";
import { cn } from "@/lib/utils";
import type { PublicStoreConfig } from "@/shared/settings";

// FR-A6.1: the uploaded store logo when there is one, else the Zain Wear wordmark.
export function StoreLogo({
  store,
  className,
  imgClassName,
}: {
  store: Pick<PublicStoreConfig["store"], "name" | "logoUrl">;
  /** Wordmark size classes. */
  className?: string;
  /** Logo image size classes (height; width follows the image). */
  imgClassName?: string;
}) {
  if (store.logoUrl) {
    return (
      <img
        src={store.logoUrl}
        alt={store.name}
        height={40}
        data-testid="store-logo"
        className={cn("h-10 w-auto max-w-40 object-contain", imgClassName)}
      />
    );
  }
  return <Wordmark name={store.name} className={className} />;
}

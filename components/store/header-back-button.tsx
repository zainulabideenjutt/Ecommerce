"use client";

import ArrowLeft from "lucide-react/icons/arrow-left";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n/store";
import { cn } from "@/lib/utils";

// App-style back arrow for the phone header on product pages. Goes back in history when the
// visitor came from inside the store, otherwise to the home page (e.g. opened from a shared link).
export function HeaderBackButton({ className }: { className?: string }) {
  const router = useRouter();
  const goBack = () => {
    if (previousPageIsInStore()) router.back();
    else router.push("/");
  };
  return (
    <Button type="button" variant="ghost" size="icon" aria-label={t("header.back")} onClick={goBack} className={cn(className)}>
      <ArrowLeft aria-hidden className="size-5" />
    </Button>
  );
}

function previousPageIsInStore(): boolean {
  try {
    // Navigation API (Chrome, Edge, Safari 26+): look at the actual previous history entry.
    const nav = (window as { navigation?: { currentEntry?: { index: number } | null; entries(): { url: string | null }[] } }).navigation;
    if (nav?.currentEntry) {
      const prev = nav.entries()[nav.currentEntry.index - 1];
      return Boolean(prev?.url && new URL(prev.url).origin === window.location.origin);
    }
    // Fallback: the page was opened from a store link, or the visitor has moved around inside the store.
    if (window.history.length <= 1) return false;
    return !document.referrer || new URL(document.referrer).origin === window.location.origin;
  } catch {
    return false;
  }
}

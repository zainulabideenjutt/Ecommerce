"use client";

import * as React from "react";
import Download from "lucide-react/icons/download";
import Smartphone from "lucide-react/icons/smartphone";
import X from "lucide-react/icons/x";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

const DISMISS_KEY = "totbay:pwa-install-dismissed";
const DISMISS_TTL_MS = 14 * 24 * 60 * 60 * 1000;

function isStandalone(): boolean {
  if (typeof window === "undefined") return true;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return window.matchMedia?.("(display-mode: standalone)").matches || nav.standalone === true;
}

function isIosSafari(): boolean {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent;
  const isIos = /iPad|iPhone|iPod/.test(ua) || (window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1);
  const isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
  return isIos && isSafari;
}

function isDismissed(): boolean {
  try {
    const raw = window.localStorage.getItem(DISMISS_KEY);
    if (!raw) return false;
    return Date.now() - Number(raw) < DISMISS_TTL_MS;
  } catch {
    return false;
  }
}

function markDismissed(): void {
  try {
    window.localStorage.setItem(DISMISS_KEY, String(Date.now()));
  } catch {
    // ignore storage errors
  }
}

/**
 * Post-order PWA Install card: offers 1-tap install on Android/Desktop Chrome/Edge via
 * beforeinstallprompt, and shows a brief "Add to Home Screen" tip on iOS Safari.
 */
export function InstallAppPrompt({ storeName = "TotBay" }: { storeName?: string }) {
  const [deferredPrompt, setDeferredPrompt] = React.useState<BeforeInstallPromptEvent | null>(null);
  const [showIosTip, setShowIosTip] = React.useState(false);
  const [installing, setInstalling] = React.useState(false);
  const [dismissed, setDismissed] = React.useState(false);

  React.useEffect(() => {
    if (isStandalone() || isDismissed()) return;

    if (isIosSafari()) {
      setShowIosTip(true);
      return;
    }

    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setDeferredPrompt(null);
      setDismissed(true);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (dismissed || (!deferredPrompt && !showIosTip)) return null;

  const handleDismiss = () => {
    markDismissed();
    setDismissed(true);
  };

  const handleInstall = async () => {
    if (!deferredPrompt || installing) return;
    setInstalling(true);
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === "accepted") {
        toast.success(t("pwa.install.installedToast", { name: storeName }));
        setDismissed(true);
      } else {
        handleDismiss();
      }
    } catch {
      handleDismiss();
    } finally {
      setDeferredPrompt(null);
      setInstalling(false);
    }
  };

  return (
    <section
      aria-label={t("pwa.install.title", { name: storeName })}
      data-testid="pwa-install-card"
      className="flex flex-col justify-between gap-3 rounded-xl border bg-card p-4 shadow-card sm:flex-row sm:items-center sm:p-5 print:hidden"
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden
          className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand"
        >
          <Smartphone className="size-5" />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground">{t("pwa.install.title", { name: storeName })}</p>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            {showIosTip ? t("pwa.install.iosHint", { name: storeName }) : t("pwa.install.body")}
          </p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {deferredPrompt ? (
          <Button
            type="button"
            size="sm"
            disabled={installing}
            onClick={() => void handleInstall()}
            className="min-h-11 px-4 lg:h-9 lg:min-h-0"
          >
            <Download aria-hidden className="size-4" />
            {t("pwa.install.button")}
          </Button>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={handleDismiss}
          aria-label={t("pwa.install.dismiss")}
          className="min-h-11 min-w-11 text-muted-foreground lg:min-h-8 lg:min-w-8"
        >
          <X aria-hidden className="size-4" />
        </Button>
      </div>
    </section>
  );
}

"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

// App-style Back for sheets and dialogs: while one is open it owns a history entry (same URL),
// so the phone's Back button closes it instead of leaving the page. Closing it any other way
// (X, Esc, tap outside) removes that entry again, so Back never lands on a dead step.

const ENTRY_KEY = "zwOverlay";
let nextEntryId = 0;
/** A history.back() that removes an overlay entry and has not landed yet. */
let pendingBack: Promise<void> | null = null;

function isCurrentEntry(id: number): boolean {
  const state = window.history.state as Record<string, unknown> | null;
  return state?.[ENTRY_KEY] === id;
}

/** history.back(), resolved once popstate fires or after a short safeguard timeout. */
function back(): Promise<void> {
  const landed = new Promise<void>((resolve) => {
    const onPop = () => {
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(() => {
      window.removeEventListener("popstate", onPop);
      resolve();
    }, 500);
    window.addEventListener("popstate", onPop, { once: true });
  });
  window.history.back();
  const tracked: Promise<void> = landed.then(() => {
    if (pendingBack === tracked) pendingBack = null;
  });
  pendingBack = tracked;
  return tracked;
}

/** A plain left click on a same-site link that the router would follow. */
function inAppLinkTarget(event: MouseEvent): string | null {
  if (event.defaultPrevented || event.button !== 0) return null;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  const anchor = (event.target as Element | null)?.closest?.("a[href]");
  if (!(anchor instanceof HTMLAnchorElement)) return null;
  if ((anchor.target && anchor.target !== "_self") || anchor.hasAttribute("download")) return null;
  const url = new URL(anchor.href, window.location.href);
  if (url.origin !== window.location.origin) return null;
  return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * Closes an overlay on Back. `open` is the overlay's open state; `onClose` closes it.
 * A link inside the overlay first takes the overlay's entry off history, then navigates,
 * so the visited page sits directly after this one (Back from it returns here, once).
 */
export function useCloseOnBack(open: boolean, onClose: () => void): void {
  const router = useRouter();
  const onCloseRef = React.useRef(onClose);
  React.useLayoutEffect(() => {
    onCloseRef.current = onClose;
  });

  React.useEffect(() => {
    if (!open) return;
    const id = ++nextEntryId;
    let pushed = false;
    let disposed = false;
    // The entry is already gone (Back pressed, or a link inside took it off).
    let entryGone = false;

    const onPopState = () => {
      if (isCurrentEntry(id)) return;
      entryGone = true;
      onCloseRef.current();
    };

    const onClick = (event: MouseEvent) => {
      if (!pushed || entryGone || !isCurrentEntry(id)) return;
      const href = inAppLinkTarget(event);
      if (href === null) return;
      event.preventDefault();
      // A link to the page already open (e.g. that page's own tab in the tab bar) only closes the
      // overlay; the cleanup below then takes the overlay's entry off history.
      if (href === `${window.location.pathname}${window.location.search}${window.location.hash}`) {
        onCloseRef.current();
        return;
      }
      entryGone = true;
      window.removeEventListener("popstate", onPopState);
      onCloseRef.current();
      void back().then(() => router.push(href));
    };

    // Wait for an earlier overlay's entry to come off first (e.g. Quick View closing as the bag
    // opens), or that history.back() would remove this overlay's entry instead.
    void (pendingBack ?? Promise.resolve()).then(() => {
      if (disposed) return;
      window.history.pushState({ [ENTRY_KEY]: id }, "");
      pushed = true;
      window.addEventListener("popstate", onPopState);
    });
    // Capture phase: runs before the link's own handler, so the router doesn't navigate first.
    document.addEventListener("click", onClick, true);

    return () => {
      disposed = true;
      window.removeEventListener("popstate", onPopState);
      document.removeEventListener("click", onClick, true);
      if (pushed && !entryGone && isCurrentEntry(id)) void back();
    };
  }, [open, router]);
}

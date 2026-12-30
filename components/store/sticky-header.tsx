"use client";

import { useEffect, useRef, useState } from "react";

// Sticky store header shell: marks itself once the page scrolls and publishes its
// height as `--store-header-h` asynchronously via ResizeObserver (avoids forced layout on mount).
export function StickyHeader({ className, children }: { className?: string; children: React.ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const root = document.documentElement;
    let lastHeight = -1;
    const onScroll = () => setScrolled(window.scrollY > 4);
    if (window.scrollY > 4) setScrolled(true);
    window.addEventListener("scroll", onScroll, { passive: true });
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      const nextHeight = Math.round(
        entry?.borderBoxSize?.[0]?.blockSize ?? entry?.contentRect.height ?? 0,
      );
      if (nextHeight > 0 && nextHeight !== lastHeight) {
        lastHeight = nextHeight;
        root.style.setProperty("--store-header-h", `${nextHeight}px`);
      }
    });
    observer.observe(el);
    return () => {
      window.removeEventListener("scroll", onScroll);
      observer.disconnect();
      root.style.removeProperty("--store-header-h");
    };
  }, []);

  return (
    <header
      ref={ref}
      data-scrolled={scrolled ? "" : undefined}
      className={className}
    >
      {children}
    </header>
  );
}

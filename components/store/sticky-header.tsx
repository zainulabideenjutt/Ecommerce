"use client";

import { useEffect, useRef, useState } from "react";

// Sticky store header shell: marks itself once the page scrolls and publishes its
// height as `--store-header-h` so other sticky bars (listing toolbar) can sit right below it.
export function StickyHeader({ className, children }: { className?: string; children: React.ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const root = document.documentElement;
    const onScroll = () => setScrolled(window.scrollY > 4);
    const publishHeight = () => root.style.setProperty("--store-header-h", `${el.offsetHeight}px`);
    onScroll();
    publishHeight();
    window.addEventListener("scroll", onScroll, { passive: true });
    const observer = new ResizeObserver(publishHeight);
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

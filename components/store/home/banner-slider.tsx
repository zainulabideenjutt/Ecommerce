"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import ChevronLeft from "lucide-react/icons/chevron-left";
import ChevronRight from "lucide-react/icons/chevron-right";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import type { StorefrontBanner } from "@/shared/storefront";

const AUTO_ADVANCE_MS = 6000;
const SWIPE_THRESHOLD_PX = 40;

function BannerSlideContent({ banner, priority }: { banner: StorefrontBanner; priority: boolean }) {
  const desktopImg = banner.image ?? banner.mobileImage;
  const mobileImg = banner.mobileImage ?? banner.image;

  if (!desktopImg && !mobileImg) {
    return (
      <div className="relative flex aspect-[16/10] w-full items-center justify-center overflow-hidden bg-brand-soft px-6 py-12 text-center sm:aspect-[21/9] md:aspect-[8/3] md:max-h-[540px]">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(50rem_25rem_at_50%_0%,var(--background),transparent)] opacity-40"
        />
        <p className="relative max-w-2xl text-2xl font-semibold tracking-tight text-brand-soft-foreground text-balance sm:text-4xl">
          {banner.title}
        </p>
      </div>
    );
  }

  return (
    <div className="relative w-full overflow-hidden bg-muted">
      {desktopImg ? (
        <img
          src={desktopImg.src}
          srcSet={desktopImg.srcSet}
          sizes="100vw"
          alt={banner.title}
          width={1920}
          height={720}
          loading={priority ? "eager" : "lazy"}
          decoding="async"
          className="hidden aspect-[8/3] max-h-[540px] w-full object-cover md:block"
        />
      ) : null}
      {mobileImg ? (
        <img
          src={mobileImg.src}
          srcSet={mobileImg.srcSet}
          sizes="100vw"
          alt={banner.title}
          width={768}
          height={960}
          loading={priority ? "eager" : "lazy"}
          decoding="async"
          className="block aspect-[4/5] max-h-[520px] w-full object-cover sm:aspect-[16/10] md:hidden"
        />
      ) : null}
    </div>
  );
}

export function BannerSlider({ banners }: { banners: StorefrontBanner[] }) {
  const [index, setIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const count = banners.length;
  const activeIndex = count > 0 ? index % count : 0;

  const goPrev = useCallback(() => {
    if (count <= 1) return;
    setIndex((current) => (current - 1 + count) % count);
  }, [count]);

  const goNext = useCallback(() => {
    if (count <= 1) return;
    setIndex((current) => (current + 1) % count);
  }, [count]);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setPrefersReducedMotion(mq.matches);
    const onChange = (event: MediaQueryListEvent) => setPrefersReducedMotion(event.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    if (count <= 1 || isPaused || prefersReducedMotion) return;
    const timer = window.setInterval(() => {
      setIndex((current) => (current + 1) % count);
    }, AUTO_ADVANCE_MS);
    return () => window.clearInterval(timer);
  }, [count, isPaused, prefersReducedMotion]);

  if (count === 0) return null;

  const handleTouchStart = (event: React.TouchEvent<HTMLElement>) => {
    const touch = event.touches[0];
    if (!touch) return;
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleTouchEnd = (event: React.TouchEvent<HTMLElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    const touch = event.changedTouches[0];
    if (!start || !touch || count <= 1) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dx) >= SWIPE_THRESHOLD_PX && Math.abs(dx) > Math.abs(dy)) {
      if (dx < 0) {
        goNext();
      } else {
        goPrev();
      }
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (count <= 1) return;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      goPrev();
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      goNext();
    }
  };

  return (
    <section
      aria-roledescription="carousel"
      aria-label={t("home.slider.label")}
      className="relative overflow-hidden border-b bg-muted/30"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onFocus={() => setIsPaused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setIsPaused(false);
        }
      }}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      onKeyDown={handleKeyDown}
    >
      <div
        className={cn(
          "flex",
          !prefersReducedMotion && "transition-transform duration-500 ease-out",
        )}
        style={{ transform: `translate3d(-${activeIndex * 100}%, 0, 0)` }}
      >
        {banners.map((banner, i) => {
          const isActive = i === activeIndex;
          const slide = <BannerSlideContent banner={banner} priority={i === 0} />;
          const isInternal = banner.linkUrl?.startsWith("/") ?? false;

          return (
            <div
              key={banner.id}
              role="group"
              aria-roledescription="slide"
              aria-label={`${i + 1} / ${count}: ${banner.title}`}
              aria-hidden={!isActive}
              className="w-full shrink-0"
            >
              {banner.linkUrl ? (
                isInternal ? (
                  <Link
                    href={banner.linkUrl}
                    aria-label={banner.title}
                    tabIndex={isActive ? undefined : -1}
                    className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                  >
                    {slide}
                  </Link>
                ) : (
                  <a
                    href={banner.linkUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={banner.title}
                    tabIndex={isActive ? undefined : -1}
                    className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                  >
                    {slide}
                  </a>
                )
              ) : (
                slide
              )}
            </div>
          );
        })}
      </div>

      {count > 1 ? (
        <>
          <Button
            type="button"
            variant="secondary"
            size="icon"
            onClick={goPrev}
            aria-label={t("home.slider.prev")}
            className="absolute top-1/2 start-3 z-10 size-11 -translate-y-1/2 rounded-full border border-border/60 bg-background/85 text-foreground shadow-sm backdrop-blur hover:bg-background sm:start-5 lg:size-11"
          >
            <ChevronLeft aria-hidden className="size-5" />
          </Button>

          <Button
            type="button"
            variant="secondary"
            size="icon"
            onClick={goNext}
            aria-label={t("home.slider.next")}
            className="absolute top-1/2 end-3 z-10 size-11 -translate-y-1/2 rounded-full border border-border/60 bg-background/85 text-foreground shadow-sm backdrop-blur hover:bg-background sm:end-5 lg:size-11"
          >
            <ChevronRight aria-hidden className="size-5" />
          </Button>

          <div className="pointer-events-none absolute inset-x-0 bottom-2 z-10 flex justify-center sm:bottom-3">
            <div className="pointer-events-auto inline-flex items-center rounded-full border border-border/50 bg-background/80 px-1 shadow-xs backdrop-blur">
              {banners.map((banner, i) => {
                const isActive = i === activeIndex;
                return (
                  <button
                    key={banner.id}
                    type="button"
                    onClick={() => setIndex(i)}
                    aria-label={t("home.slider.goTo", { index: i + 1 })}
                    aria-current={isActive ? "true" : undefined}
                    className="flex size-11 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "h-2 rounded-full transition-all",
                        isActive ? "w-6 bg-primary" : "w-2 bg-foreground/35 hover:bg-foreground/60",
                      )}
                    />
                  </button>
                );
              })}
            </div>
          </div>
        </>
      ) : null}
    </section>
  );
}

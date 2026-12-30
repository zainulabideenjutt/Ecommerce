"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import ArrowRight from "lucide-react/icons/arrow-right";
import ChevronLeft from "lucide-react/icons/chevron-left";
import ChevronRight from "lucide-react/icons/chevron-right";
import Pause from "lucide-react/icons/pause";
import Play from "lucide-react/icons/play";
import { routes } from "@/components/store/links";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n/store";
import { cn } from "@/lib/utils";
import type { StorefrontBanner } from "@/shared/storefront";

const AUTO_ADVANCE_MS = 6000;
const SWIPE_THRESHOLD_PX = 40;

interface HeroCopy {
  kicker: string;
  tagline: string;
}

// One link wrapper for internal and external banner targets.
function BannerLink({
  href,
  label,
  active,
  className,
  children,
}: {
  href: string;
  label?: string;
  active: boolean;
  className: string;
  children: React.ReactNode;
}) {
  const props = { "aria-label": label, tabIndex: active ? undefined : -1, className };
  return href.startsWith("/") ? (
    <Link href={href} prefetch={false} {...props}>
      {children}
    </Link>
  ) : (
    <a href={href} target="_blank" rel="noopener noreferrer" {...props}>
      {children}
    </a>
  );
}

// Phones: full-bleed photo with the words over it. Desktop: words on the left, photo on the right.
function BannerSlideContent({
  banner,
  priority,
  active,
  copy,
}: {
  banner: StorefrontBanner;
  priority: boolean;
  active: boolean;
  copy: HeroCopy;
}) {
  const desktopImg = banner.image ?? banner.mobileImage;
  const mobileImg = banner.mobileImage ?? banner.image;
  const href = banner.linkUrl || routes.shop;
  const fallbackImg = mobileImg ?? desktopImg;
  const image = fallbackImg ? (
    <picture className="block h-full w-full">
      {desktopImg ? (
        <source
          media="(min-width: 1024px)"
          srcSet={desktopImg.srcSet}
          sizes="(min-width: 1280px) 700px, 58vw"
          width={1920}
          height={720}
        />
      ) : null}
      <img
        src={fallbackImg.src}
        srcSet={fallbackImg.srcSet}
        sizes="100vw"
        alt={banner.title}
        width={768}
        height={960}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : undefined}
        decoding="async"
        className="block h-full w-full object-cover"
      />
    </picture>
  ) : null;

  return (
    <div className="relative grid h-full lg:grid-cols-12">
      <div className="relative aspect-square max-h-[560px] w-full overflow-hidden bg-surface-mid sm:aspect-[16/10] lg:order-2 lg:col-span-7 lg:aspect-auto lg:h-full lg:max-h-none lg:min-h-[540px]">
        <div className="absolute inset-0">
          {banner.linkUrl ? (
            <BannerLink
              href={banner.linkUrl}
              label={banner.title}
              active={active}
              className="block h-full w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              {image}
            </BannerLink>
          ) : (
            image
          )}
        </div>
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent lg:hidden" />
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col gap-3 p-5 text-white lg:pointer-events-auto lg:static lg:order-1 lg:col-span-5 lg:justify-center lg:gap-6 lg:p-14 lg:pb-24 lg:text-foreground">
        <p className="hidden text-xs font-semibold tracking-[0.2em] text-brand uppercase lg:block">{copy.kicker}</p>
        <p className="text-[1.75rem] leading-[1.12] font-semibold tracking-tight text-balance lg:text-5xl lg:leading-[1.08]">
          {banner.title}
        </p>
        <p className="max-w-[30ch] text-sm leading-relaxed text-white/85 lg:max-w-md lg:text-base lg:text-muted-foreground">
          {copy.tagline}
        </p>
        <div className="pointer-events-auto lg:pt-2">
          <Button
            asChild
            className="h-12 w-full bg-white text-black shadow-md hover:bg-white/90 lg:h-12 lg:w-auto lg:bg-inverse lg:px-7 lg:text-inverse-foreground lg:shadow-none lg:hover:bg-inverse/90"
          >
            <BannerLink href={href} active={active} className="">
              {t("home.hero.shopCta")}
              <ArrowRight aria-hidden />
            </BannerLink>
          </Button>
        </div>
      </div>
    </div>
  );
}

export function BannerSlider({
  banners,
  kicker,
  tagline,
}: {
  banners: StorefrontBanner[];
} & HeroCopy) {
  const [index, setIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [userPaused, setUserPaused] = useState(false);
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
    if (count <= 1 || typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (mq.matches) setPrefersReducedMotion(true);
    const onChange = (event: MediaQueryListEvent) => setPrefersReducedMotion(event.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [count]);

  useEffect(() => {
    if (count <= 1 || isPaused || userPaused || prefersReducedMotion) return;
    const timer = window.setInterval(() => {
      setIndex((current) => (current + 1) % count);
    }, AUTO_ADVANCE_MS);
    return () => window.clearInterval(timer);
  }, [count, isPaused, userPaused, prefersReducedMotion]);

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
    <div className="mx-auto w-full max-w-7xl lg:px-12 lg:pt-8">
      <section
        aria-roledescription="carousel"
        aria-label={t("home.slider.label")}
        className="relative overflow-hidden bg-surface lg:rounded-xl lg:shadow-card"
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
          className={cn("flex", !prefersReducedMotion && "transition-transform duration-500 ease-out")}
          style={{ transform: `translate3d(-${activeIndex * 100}%, 0, 0)` }}
        >
          {banners.map((banner, i) => {
            const isActive = i === activeIndex;
            return (
              <div
                key={banner.id}
                role="group"
                aria-roledescription="slide"
                aria-label={`${i + 1} / ${count}: ${banner.title}`}
                aria-hidden={!isActive}
                inert={!isActive}
                className="w-full shrink-0"
              >
                <BannerSlideContent banner={banner} priority={i === 0} active={isActive} copy={{ kicker, tagline }} />
              </div>
            );
          })}
        </div>

        {count > 1 ? (
          <div className="absolute end-2 top-2 z-10 flex items-center lg:start-10 lg:end-[58.333%] lg:top-auto lg:bottom-6 lg:justify-between lg:pe-14">
            <div className="flex items-center rounded-full bg-background/80 px-1 backdrop-blur lg:bg-transparent lg:px-0 lg:backdrop-blur-none">
              {banners.map((banner, i) => {
                const isActive = i === activeIndex;
                return (
                  <button
                    key={banner.id}
                    type="button"
                    onClick={() => setIndex(i)}
                    aria-label={t("home.slider.goTo", { index: i + 1 })}
                    aria-current={isActive ? "true" : undefined}
                    className="group/dot flex size-11 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:h-8 lg:w-7"
                  >
                    <span aria-hidden className="relative flex h-1.5 w-5 items-center justify-center">
                      <span
                        className={cn(
                          "size-1.5 rounded-full bg-foreground/45 transition-opacity duration-300 ease-out group-hover/dot:bg-foreground/75 motion-reduce:transition-none",
                          isActive ? "opacity-0" : "opacity-100",
                        )}
                      />
                      <span
                        className={cn(
                          "absolute inset-0 origin-center rounded-full bg-inverse transition-[transform,opacity] duration-300 ease-out motion-reduce:transition-none dark:bg-foreground",
                          isActive ? "scale-x-100 opacity-100" : "scale-x-[0.3] opacity-0",
                        )}
                      />
                    </span>
                  </button>
                );
              })}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setUserPaused((p) => !p)}
                aria-pressed={userPaused}
                aria-label={userPaused ? "Play slideshow" : "Pause slideshow"}
                className="rounded-full"
              >
                {userPaused ? <Play aria-hidden className="size-4" /> : <Pause aria-hidden className="size-4" />}
              </Button>
            </div>
            <div className="hidden items-center gap-1 lg:flex">
              <Button type="button" variant="ghost" size="icon" onClick={goPrev} aria-label={t("home.slider.prev")} className="rounded-full">
                <ChevronLeft aria-hidden />
              </Button>
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                {String(activeIndex + 1).padStart(2, "0")} / {String(count).padStart(2, "0")}
              </span>
              <Button type="button" variant="ghost" size="icon" onClick={goNext} aria-label={t("home.slider.next")} className="rounded-full">
                <ChevronRight aria-hidden />
              </Button>
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}

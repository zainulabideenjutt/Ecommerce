"use client";

import * as React from "react";
import ChevronDown from "lucide-react/icons/chevron-down";
import ChevronLeft from "lucide-react/icons/chevron-left";
import ChevronRight from "lucide-react/icons/chevron-right";
import ChevronUp from "lucide-react/icons/chevron-up";
import Package from "lucide-react/icons/package";
import RefreshCw from "lucide-react/icons/refresh-cw";
import RotateCcw from "lucide-react/icons/rotate-ccw";
import X from "lucide-react/icons/x";
import ZoomIn from "lucide-react/icons/zoom-in";
import ZoomOut from "lucide-react/icons/zoom-out";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import type { StorefrontProductImage } from "@/shared/storefront";

export interface ProductGalleryProps {
  images: StorefrontProductImage[];
  productName: string;
  /** Optional control overlaid on the top-right corner of the main photo (e.g. wishlist heart on mobile). */
  topRightOverlay?: React.ReactNode;
}

const MIN_SCALE = 1;
const MAX_SCALE = 3;
// Hover magnifier: a square lens follows the mouse and shows that spot enlarged; the photo itself stays still.
const LENS_SIZE = 180;
const LENS_ZOOM = 2.5;
const LENS_BORDER = 2; // matches the lens's border-2

type HoverZoom = {
  active: boolean;
  /** Cursor point on the photo (px from its top-left). */
  x: number;
  y: number;
  /** Lens centre: the cursor point, held inside the photo's edges. */
  lensX: number;
  lensY: number;
  width: number;
  height: number;
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function touchDistance(t1: React.Touch, t2: React.Touch): number {
  return Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
}

export function ProductGallery({ images, productName, topRightOverlay }: ProductGalleryProps) {
  const [activeIndex, setActiveIndex] = React.useState(0);
  const [imageStatus, setImageStatus] = React.useState<"loading" | "loaded" | "error">("loaded");
  const [retryKey, setRetryKey] = React.useState(0);
  const mainImgRef = React.useRef<HTMLImageElement | null>(null);
  const preloadedRef = React.useRef<Set<string>>(new Set());
  const [zoomOpen, setZoomOpen] = React.useState(false);
  const [scale, setScale] = React.useState(1);
  const [offset, setOffset] = React.useState({ x: 0, y: 0 });
  const [canHoverZoom, setCanHoverZoom] = React.useState(false);
  const [hoverZoom, setHoverZoom] = React.useState<HoverZoom>({
    active: false,
    x: 0,
    y: 0,
    lensX: 0,
    lensY: 0,
    width: 0,
    height: 0,
  });

  // Touch & drag tracking refs for swipe, pinch-zoom, and pan.
  const swipeStartRef = React.useRef<{ x: number; y: number } | null>(null);
  const pinchStartRef = React.useRef<{ dist: number; scale: number } | null>(null);
  const panStartRef = React.useRef<{
    clientX: number;
    clientY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);
  const wasDraggingRef = React.useRef(false);
  const lastTapRef = React.useRef<number>(0);

  const count = images.length;
  const safeIndex = count > 0 ? Math.min(activeIndex, count - 1) : 0;
  const activeImage = images[safeIndex] ?? null;

  const preloadImage = React.useCallback((img: StorefrontProductImage | undefined) => {
    if (!img || typeof window === "undefined") return;
    if (preloadedRef.current.has(img.src)) return;
    preloadedRef.current.add(img.src);
    const loader = new window.Image();
    if (img.srcSet) loader.srcset = img.srcSet;
    loader.sizes = "(min-width: 1024px) 46vw, 100vw";
    loader.src = img.src;
  }, []);

  // Sync loading state on image switch: if already complete, reflect loaded vs error
  // (prevents infinite spinner when an image errored before hydration). Keep the initial
  // SSR slide visible while streaming so LCP paint is never hidden behind a shimmer.
  React.useEffect(() => {
    if (!activeImage) return;
    const el = mainImgRef.current;
    if (el?.complete) {
      setImageStatus(el.naturalWidth > 0 ? "loaded" : "error");
      return;
    }
    if (safeIndex === 0 && retryKey === 0) {
      setImageStatus("loaded");
      return;
    }
    setImageStatus("loading");
  }, [activeImage?.src, retryKey, safeIndex]);

  // Gently preload adjacent images in the background for snappier switching on slow networks.
  React.useEffect(() => {
    if (count <= 1) return;
    preloadImage(images[(safeIndex + 1) % count]);
    if (count > 2) preloadImage(images[(safeIndex - 1 + count) % count]);
  }, [safeIndex, count, images, preloadImage]);

  const activeImageSrc = activeImage
    ? retryKey > 0
      ? `${activeImage.src}${activeImage.src.includes("?") ? "&" : "?"}r=${retryKey}`
      : activeImage.src
    : "";

  const resetZoomTransform = React.useCallback(() => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
  }, []);

  const selectIndex = React.useCallback(
    (index: number) => {
      if (count === 0) return;
      const wrapped = ((index % count) + count) % count;
      setActiveIndex(wrapped);
      setRetryKey(0);
      resetZoomTransform();
    },
    [count, resetZoomTransform],
  );

  const goPrev = React.useCallback(() => selectIndex(safeIndex - 1), [safeIndex, selectIndex]);

  // Thumbnail strip: no browser scrollbar. Fades (and arrows on desktop) show when more thumbnails
  // are hidden at either end, and the selected thumbnail is always scrolled into view.
  const stripRef = React.useRef<HTMLDivElement>(null);
  const [stripOverflow, setStripOverflow] = React.useState({ start: false, end: false });

  const updateStripOverflow = React.useCallback(() => {
    const el = stripRef.current;
    if (!el) return;
    const vertical = el.scrollHeight > el.clientHeight + 1;
    const pos = vertical ? el.scrollTop : el.scrollLeft;
    const max = vertical ? el.scrollHeight - el.clientHeight : el.scrollWidth - el.clientWidth;
    const next = { start: pos > 1, end: pos < max - 1 };
    setStripOverflow((prev) => (prev.start === next.start && prev.end === next.end ? prev : next));
  }, []);

  React.useEffect(() => {
    const el = stripRef.current;
    if (!el) return;
    updateStripOverflow();
    el.addEventListener("scroll", updateStripOverflow, { passive: true });
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(updateStripOverflow) : null;
    observer?.observe(el);
    return () => {
      el.removeEventListener("scroll", updateStripOverflow);
      observer?.disconnect();
    };
  }, [count, updateStripOverflow]);

  const scrollBehavior = (): ScrollBehavior =>
    typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";

  // A thumbnail picked by mouse hover is already under the pointer: don't move the strip under it.
  const hoverPickRef = React.useRef(false);

  // Scrolls only the strip, never the page.
  React.useEffect(() => {
    if (hoverPickRef.current) {
      hoverPickRef.current = false;
      return;
    }
    const strip = stripRef.current;
    const thumb = strip?.querySelector<HTMLElement>(`[data-thumb-index="${safeIndex}"]`);
    if (!strip || !thumb) return;
    const s = strip.getBoundingClientRect();
    const r = thumb.getBoundingClientRect();
    const pad = 24;
    const vertical = strip.scrollHeight > strip.clientHeight + 1;
    const delta = vertical
      ? r.top < s.top ? r.top - s.top - pad : r.bottom > s.bottom ? r.bottom - s.bottom + pad : 0
      : r.left < s.left ? r.left - s.left - pad : r.right > s.right ? r.right - s.right + pad : 0;
    if (delta !== 0) strip.scrollBy({ [vertical ? "top" : "left"]: delta, behavior: scrollBehavior() });
  }, [safeIndex]);

  const scrollStrip = (direction: 1 | -1) => {
    const el = stripRef.current;
    if (!el) return;
    el.scrollBy({ top: direction * el.clientHeight * 0.75, behavior: scrollBehavior() });
  };
  const goNext = React.useCallback(() => selectIndex(safeIndex + 1), [safeIndex, selectIndex]);

  const clearHoverZoom = React.useCallback(() => {
    setHoverZoom((prev) => (prev.active ? { ...prev, active: false } : prev));
  }, []);

  // Desktop hover zoom is only enabled for fine-pointer devices without reduced motion.
  React.useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const pointerQuery = window.matchMedia("(hover: hover) and (pointer: fine)");
    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

    const update = () => {
      const enabled = pointerQuery.matches && !motionQuery.matches;
      setCanHoverZoom(enabled);
      if (!enabled) {
        setHoverZoom((prev) => (prev.active ? { ...prev, active: false } : prev));
      }
    };

    update();
    pointerQuery.addEventListener("change", update);
    motionQuery.addEventListener("change", update);
    return () => {
      pointerQuery.removeEventListener("change", update);
      motionQuery.removeEventListener("change", update);
    };
  }, []);

  const openZoom = () => {
    if (!activeImage) return;
    clearHoverZoom();
    resetZoomTransform();
    setZoomOpen(true);
  };

  const updateHoverZoom = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (!canHoverZoom || zoomOpen) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    // The exact point under the cursor is what gets magnified; only the lens box itself is
    // kept far enough from the edges that it stays on the photo.
    const half = Math.min(LENS_SIZE, rect.width, rect.height) / 2;
    const x = clamp(event.clientX - rect.left, 0, rect.width);
    const y = clamp(event.clientY - rect.top, 0, rect.height);
    const lensX = clamp(x, half, rect.width - half);
    const lensY = clamp(y, half, rect.height - half);
    setHoverZoom({ active: true, x, y, lensX, lensY, width: rect.width, height: rect.height });
  };

  const closeZoom = React.useCallback(() => {
    setZoomOpen(false);
    resetZoomTransform();
  }, [resetZoomTransform]);

  const adjustZoom = React.useCallback((delta: number) => {
    setScale((prev) => {
      const next = clamp(Math.round((prev + delta) * 100) / 100, MIN_SCALE, MAX_SCALE);
      if (next <= 1) {
        setOffset({ x: 0, y: 0 });
      }
      return next;
    });
  }, []);

  // Lock page scroll & bind keyboard controls while zoom lightbox is open.
  React.useEffect(() => {
    if (!zoomOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeZoom();
      } else if (event.key === "ArrowLeft" && count > 1) {
        goPrev();
      } else if (event.key === "ArrowRight" && count > 1) {
        goNext();
      } else if (event.key === "+" || event.key === "=") {
        adjustZoom(0.5);
      } else if (event.key === "-") {
        adjustZoom(-0.5);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [zoomOpen, count, closeZoom, goPrev, goNext, adjustZoom]);

  // Main gallery swipe handlers on mobile.
  const handleMainTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    if (event.touches.length !== 1 || count <= 1) return;
    const touch = event.touches[0];
    if (!touch) return;
    swipeStartRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleMainTouchEnd = (event: React.TouchEvent<HTMLDivElement>) => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    if (!start || event.changedTouches.length !== 1 || count <= 1) return;
    const end = event.changedTouches[0];
    if (!end) return;
    const dx = end.clientX - start.x;
    const dy = end.clientY - start.y;
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      if (dx < 0) goNext();
      else goPrev();
    }
  };

  // Lightbox two-finger pinch-zoom + single-finger pan + double-tap toggle.
  const handleZoomTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    if (event.touches.length === 2) {
      const t1 = event.touches[0];
      const t2 = event.touches[1];
      if (!t1 || !t2) return;
      panStartRef.current = null;
      pinchStartRef.current = {
        dist: Math.max(1, touchDistance(t1, t2)),
        scale,
      };
      return;
    }

    if (event.touches.length === 1) {
      const touch = event.touches[0];
      if (!touch) return;
      const now = Date.now();
      if (now - lastTapRef.current < 280) {
        lastTapRef.current = 0;
        if (scale > 1) {
          resetZoomTransform();
        } else {
          setScale(2);
        }
        return;
      }
      lastTapRef.current = now;

      if (scale > 1) {
        panStartRef.current = {
          clientX: touch.clientX,
          clientY: touch.clientY,
          originX: offset.x,
          originY: offset.y,
          moved: false,
        };
      }
    }
  };

  const handleZoomTouchMove = (event: React.TouchEvent<HTMLDivElement>) => {
    if (event.touches.length === 2 && pinchStartRef.current) {
      const t1 = event.touches[0];
      const t2 = event.touches[1];
      if (!t1 || !t2) return;
      const currentDist = touchDistance(t1, t2);
      const nextScale = clamp(
        pinchStartRef.current.scale * (currentDist / pinchStartRef.current.dist),
        MIN_SCALE,
        MAX_SCALE,
      );
      setScale(nextScale);
      if (nextScale <= 1) {
        setOffset({ x: 0, y: 0 });
      }
      return;
    }

    if (event.touches.length === 1 && panStartRef.current && scale > 1) {
      const touch = event.touches[0];
      if (!touch) return;
      const dx = touch.clientX - panStartRef.current.clientX;
      const dy = touch.clientY - panStartRef.current.clientY;
      const maxPan = 240 * (scale - 1);
      panStartRef.current.moved = true;
      setOffset({
        x: clamp(panStartRef.current.originX + dx, -maxPan, maxPan),
        y: clamp(panStartRef.current.originY + dy, -maxPan, maxPan),
      });
    }
  };

  const handleZoomTouchEnd = (event: React.TouchEvent<HTMLDivElement>) => {
    if (event.touches.length < 2) {
      pinchStartRef.current = null;
    }
    if (event.touches.length === 0) {
      panStartRef.current = null;
    }
  };

  // Desktop mouse pan & click-to-zoom inside lightbox.
  const handleZoomMouseDown = (event: React.MouseEvent<HTMLDivElement>) => {
    if (scale <= 1) return;
    event.preventDefault();
    panStartRef.current = {
      clientX: event.clientX,
      clientY: event.clientY,
      originX: offset.x,
      originY: offset.y,
      moved: false,
    };
  };

  const handleZoomMouseMove = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!panStartRef.current || scale <= 1) return;
    const dx = event.clientX - panStartRef.current.clientX;
    const dy = event.clientY - panStartRef.current.clientY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      panStartRef.current.moved = true;
    }
    const maxPan = 280 * (scale - 1);
    setOffset({
      x: clamp(panStartRef.current.originX + dx, -maxPan, maxPan),
      y: clamp(panStartRef.current.originY + dy, -maxPan, maxPan),
    });
  };

  const handleZoomMouseUp = () => {
    const pan = panStartRef.current;
    panStartRef.current = null;
    wasDraggingRef.current = Boolean(pan?.moved);
  };

  const handleZoomWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    if (event.deltaY === 0) return;
    adjustZoom(event.deltaY < 0 ? 0.25 : -0.25);
  };

  const handleLightboxImageClick = () => {
    if (wasDraggingRef.current) {
      wasDraggingRef.current = false;
      return;
    }
    if (scale > 1) {
      resetZoomTransform();
    } else {
      setScale(2);
    }
  };

  if (!activeImage) {
    return (
      <div
        aria-label={t("product.gallery.label")}
        className="relative flex aspect-square w-full flex-col items-center justify-center gap-3 rounded-xl bg-surface-mid text-muted-foreground"
      >
        <Package aria-hidden className="size-12 opacity-60" />
        <p className="text-sm">{t("product.gallery.noImage")}</p>
        {topRightOverlay ? <div className="absolute top-3 right-3 z-10">{topRightOverlay}</div> : null}
      </div>
    );
  }

  const isHoverZooming = canHoverZoom && !zoomOpen && hoverZoom.active;

  return (
    <section
      aria-label={t("product.gallery.label")}
      className={cn(
        "flex flex-col gap-3",
        count > 1 && "lg:grid lg:grid-cols-[5rem_minmax(0,1fr)] lg:items-start lg:gap-4",
      )}
    >
      {/* Main 1:1 square frame */}
      <div
        className={cn(
          "group/stage relative aspect-square w-full overflow-hidden bg-surface-mid sm:rounded-xl",
          count > 1 && "lg:order-2",
        )}
        onTouchStart={handleMainTouchStart}
        onTouchEnd={handleMainTouchEnd}
      >
        <button
          type="button"
          onClick={openZoom}
          onMouseEnter={updateHoverZoom}
          onMouseMove={updateHoverZoom}
          onMouseLeave={clearHoverZoom}
          aria-label={t("product.gallery.zoom")}
          className="group relative block size-full cursor-crosshair focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <img
            ref={mainImgRef}
            key={`${activeImage.id}-${retryKey}`}
            src={activeImageSrc}
            srcSet={retryKey > 0 ? undefined : activeImage.srcSet}
            sizes="(min-width: 1024px) 46vw, 100vw"
            alt={activeImage.alt || productName}
            width={activeImage.width ?? 800}
            height={activeImage.height ?? 800}
            loading="eager"
            fetchPriority="high"
            decoding="async"
            onLoad={() => setImageStatus("loaded")}
            onError={() => setImageStatus("error")}
            className={cn(
              "size-full object-cover transition-opacity duration-200",
              imageStatus === "loaded" ? "opacity-100" : "opacity-0",
            )}
          />
          {imageStatus === "loading" ? (
            <div
              role="status"
              aria-live="polite"
              className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 bg-surface-mid/90"
            >
              <div className="absolute inset-0 animate-pulse bg-muted/50" />
              <div className="relative z-10 inline-flex items-center gap-2 rounded-full bg-background/90 px-3.5 py-1.5 text-xs font-medium text-foreground shadow-sm backdrop-blur-xs">
                <Spinner className="size-3.5" />
                <span>{t("product.gallery.loading")}</span>
              </div>
            </div>
          ) : null}
          {isHoverZooming && imageStatus === "loaded" ? <ZoomLens image={activeImage} zoom={hoverZoom} /> : null}
        </button>

        {imageStatus === "error" ? (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-surface-mid px-4 text-center">
            <Package aria-hidden className="size-10 text-muted-foreground/60" />
            <p className="text-sm text-muted-foreground">{t("product.gallery.loadFailed")}</p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setImageStatus("loading");
                setRetryKey((k) => k + 1);
              }}
            >
              <RefreshCw aria-hidden className="size-3.5" />
              {t("product.gallery.retry")}
            </Button>
          </div>
        ) : null}

        {/* Prev / Next arrows */}
        {count > 1 ? (
          <>
            <Button
              type="button"
              variant="secondary"
              size="icon"
              onClick={goPrev}
              aria-label={t("product.gallery.prev")}
              className="absolute top-1/2 left-2.5 hidden -translate-y-1/2 rounded-full bg-background/85 opacity-0 shadow-sm backdrop-blur-xs group-hover/stage:opacity-100 hover:bg-background focus-visible:opacity-100 lg:inline-flex"
            >
              <ChevronLeft aria-hidden className="size-5" />
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="icon"
              onClick={goNext}
              aria-label={t("product.gallery.next")}
              className="absolute top-1/2 right-2.5 hidden -translate-y-1/2 rounded-full bg-background/85 opacity-0 shadow-sm backdrop-blur-xs group-hover/stage:opacity-100 hover:bg-background focus-visible:opacity-100 lg:inline-flex"
            >
              <ChevronRight aria-hidden className="size-5" />
            </Button>
          </>
        ) : null}

        {/* Photo counter, top-right overlay, phone carousel dots and the zoom trigger */}
        {count > 1 ? (
          <span className="pointer-events-none absolute top-3 left-3 rounded-full bg-background/85 px-2.5 py-1 text-xs font-medium text-foreground shadow-xs backdrop-blur-xs tabular-nums">
            {safeIndex + 1} / {count}
          </span>
        ) : null}
        {topRightOverlay ? <div className="absolute top-3 right-3 z-10">{topRightOverlay}</div> : null}
        {count > 1 ? (
          <div className="pointer-events-none absolute inset-x-3 bottom-3 flex justify-center">
            <div className="scrollbar-none pointer-events-auto inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full bg-black/45 px-1.5 backdrop-blur-xs lg:hidden">
              {images.map((img, index) => {
                const isSelected = index === safeIndex;
                return (
                  <button
                    key={img.id}
                    type="button"
                    onClick={() => selectIndex(index)}
                    aria-label={t("product.gallery.thumbnail", { index: index + 1 })}
                    aria-current={isSelected ? "true" : undefined}
                    className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "size-2 rounded-full transition-colors",
                        isSelected ? "bg-white" : "bg-white/55",
                      )}
                    />
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
        <Button
          type="button"
          variant="secondary"
          size="icon"
          onClick={openZoom}
          aria-label={t("product.gallery.zoom")}
          className="absolute right-3 bottom-3 rounded-full bg-background/85 shadow-sm backdrop-blur-xs hover:bg-background lg:h-9 lg:w-auto lg:gap-1.5 lg:rounded-lg lg:px-3"
        >
          <ZoomIn aria-hidden className="size-4" />
          <span className="hidden text-xs font-medium lg:inline">{t("product.gallery.expand")}</span>
        </Button>
      </div>

      {/* Thumbnail strip: as tall as the main photo on desktop, hidden scrollbar, fades + arrows */}
      {count > 1 ? (
        <div className="relative lg:order-1 lg:self-stretch">
          <div
            ref={stripRef}
            className="flex scrollbar-none gap-2 overflow-x-auto overscroll-contain px-4 pt-1 pb-1 sm:px-1 lg:absolute lg:inset-0 lg:flex-col lg:gap-3 lg:overflow-x-hidden lg:overflow-y-auto lg:p-0.5"
          >
            {images.map((img, index) => {
              const isSelected = index === safeIndex;
              return (
                <button
                  key={img.id}
                  data-thumb-index={index}
                  type="button"
                  onClick={() => selectIndex(index)}
                  onMouseEnter={() => preloadImage(img)}
                  onFocus={() => preloadImage(img)}
                  onTouchStart={() => preloadImage(img)}
                  onPointerEnter={(event) => {
                    // Desktop: hovering a thumbnail shows it. Touch keeps tap-to-select.
                    if (event.pointerType !== "mouse" || index === safeIndex) return;
                    hoverPickRef.current = true;
                    selectIndex(index);
                  }}
                  aria-label={t("product.gallery.thumbnail", { index: index + 1 })}
                  aria-current={isSelected ? "true" : undefined}
                  className={cn(
                    "relative aspect-square w-14 shrink-0 overflow-hidden rounded-lg bg-surface-mid transition-opacity outline-none focus-visible:ring-3 focus-visible:ring-ring/50 lg:w-full",
                    isSelected
                      ? "ring-2 ring-brand"
                      : "opacity-75 hover:opacity-100",
                  )}
                >
                  <img
                    src={img.src}
                    srcSet={img.srcSet}
                    sizes="80px"
                    alt={img.alt || `${productName} ${index + 1}`}
                    width={img.width ?? 320}
                    height={img.height ?? 320}
                    loading="lazy"
                    decoding="async"
                    className="size-full object-cover"
                  />
                </button>
              );
            })}
          </div>
          {/* Phone/tablet: side fades on the horizontal strip */}
          <div
            aria-hidden
            className={cn(
              "pointer-events-none absolute inset-y-0 left-0 w-8 bg-linear-to-r from-background to-transparent transition-opacity lg:hidden",
              stripOverflow.start ? "opacity-100" : "opacity-0",
            )}
          />
          <div
            aria-hidden
            className={cn(
              "pointer-events-none absolute inset-y-0 right-0 w-8 bg-linear-to-l from-background to-transparent transition-opacity lg:hidden",
              stripOverflow.end ? "opacity-100" : "opacity-0",
            )}
          />
          {/* Desktop: top/bottom fades with scroll arrows */}
          {stripOverflow.start ? (
            <div className="pointer-events-none absolute inset-x-0 top-0 hidden h-14 justify-center bg-linear-to-b from-background via-background/80 to-transparent lg:flex">
              <Button
                type="button"
                variant="secondary"
                size="icon-sm"
                tabIndex={-1}
                onClick={() => scrollStrip(-1)}
                aria-label={t("product.gallery.scrollUp")}
                className="pointer-events-auto rounded-full bg-background shadow-sm"
              >
                <ChevronUp aria-hidden className="size-4" />
              </Button>
            </div>
          ) : null}
          {stripOverflow.end ? (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 hidden h-14 items-end justify-center bg-linear-to-t from-background via-background/80 to-transparent lg:flex">
              <Button
                type="button"
                variant="secondary"
                size="icon-sm"
                tabIndex={-1}
                onClick={() => scrollStrip(1)}
                aria-label={t("product.gallery.scrollDown")}
                className="pointer-events-auto rounded-full bg-background shadow-sm"
              >
                <ChevronDown aria-hidden className="size-4" />
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Fullscreen Zoom & Pinch-Zoom Lightbox (FR-4.1) using Radix Dialog for focus trap & restoration */}
      <Dialog
        open={zoomOpen}
        onOpenChange={(next) => {
          if (!next) closeZoom();
        }}
      >
        <DialogContent
          showCloseButton={false}
          className="fixed inset-0 top-0 left-0 z-50 flex h-dvh w-screen max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none border-0 bg-background/95 p-0 backdrop-blur-sm sm:max-w-none"
        >
          <DialogTitle className="sr-only">{t("product.gallery.zoom")}</DialogTitle>
          <DialogDescription className="sr-only">{productName}</DialogDescription>
          {/* Top bar */}
          <div className="flex items-center justify-between gap-2 border-b bg-background/90 px-4 py-2.5">
            <span className="text-sm font-medium text-muted-foreground tabular-nums">
              {count > 1 ? `${safeIndex + 1} / ${count}` : productName}
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => adjustZoom(-0.5)}
                disabled={scale <= MIN_SCALE}
                aria-label={t("product.gallery.zoomOut")}
              >
                <ZoomOut aria-hidden className="size-4" />
              </Button>
              <span className="min-w-12 text-center text-xs font-medium text-foreground tabular-nums">
                {Math.round(scale * 100)}%
              </span>
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => adjustZoom(0.5)}
                disabled={scale >= MAX_SCALE}
                aria-label={t("product.gallery.zoom")}
              >
                <ZoomIn aria-hidden className="size-4" />
              </Button>
              {scale > 1 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={resetZoomTransform}
                  aria-label={t("product.gallery.resetZoom")}
                >
                  <RotateCcw aria-hidden className="size-4" />
                </Button>
              ) : null}
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={closeZoom}
                aria-label={t("product.gallery.closeZoom")}
              >
                <X aria-hidden className="size-4" />
              </Button>
            </div>
          </div>

          {/* Interactive pinch/pan image area */}
          <div
            className="relative flex flex-1 touch-none items-center justify-center overflow-hidden p-4 select-none"
            onTouchStart={handleZoomTouchStart}
            onTouchMove={handleZoomTouchMove}
            onTouchEnd={handleZoomTouchEnd}
            onMouseDown={handleZoomMouseDown}
            onMouseMove={handleZoomMouseMove}
            onMouseUp={handleZoomMouseUp}
            onMouseLeave={handleZoomMouseUp}
            onWheel={handleZoomWheel}
          >
            <img
              src={activeImage.src}
              srcSet={activeImage.srcSet}
              sizes="100vw"
              alt={activeImage.alt || productName}
              width={activeImage.width ?? 1024}
              height={activeImage.height ?? 1024}
              draggable={false}
              onClick={handleLightboxImageClick}
              style={{
                transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${scale})`,
              }}
              className={cn(
                "max-h-[82dvh] max-w-full rounded-lg object-contain transition-transform duration-100 will-change-transform",
                scale > 1 ? "cursor-grab active:cursor-grabbing" : "cursor-zoom-in",
              )}
            />

            {count > 1 ? (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  size="icon"
                  onClick={goPrev}
                  aria-label={t("product.gallery.prev")}
                  className="absolute top-1/2 left-3 -translate-y-1/2 rounded-full bg-background/90 shadow-md"
                >
                  <ChevronLeft aria-hidden className="size-5" />
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="icon"
                  onClick={goNext}
                  aria-label={t("product.gallery.next")}
                  className="absolute top-1/2 right-3 -translate-y-1/2 rounded-full bg-background/90 shadow-md"
                >
                  <ChevronRight aria-hidden className="size-5" />
                </Button>
              </>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}

/** The magnifier box: a copy of the photo at LENS_ZOOM×, clipped to a square around the cursor. */
function ZoomLens({ image, zoom }: { image: StorefrontProductImage; zoom: HoverZoom }) {
  const size = Math.min(LENS_SIZE, zoom.width, zoom.height);
  const bigWidth = zoom.width * LENS_ZOOM;
  const bigHeight = zoom.height * LENS_ZOOM;
  const lensLeft = zoom.lensX - size / 2;
  const lensTop = zoom.lensY - size / 2;
  // Place the enlarged copy so the photo point under the cursor sits exactly under the cursor
  // (the inner image is positioned from the lens's padding box, inside its border).
  return (
    <span
      aria-hidden
      data-testid="zoom-lens"
      className="pointer-events-none absolute overflow-hidden rounded-lg border-2 border-background bg-surface-mid shadow-lg ring-1 ring-foreground/15"
      style={{ width: size, height: size, left: lensLeft, top: lensTop }}
    >
      <img
        src={image.src}
        srcSet={image.srcSet}
        sizes={`${Math.round(bigWidth)}px`}
        alt=""
        draggable={false}
        decoding="async"
        className="absolute max-w-none object-cover"
        style={{
          width: bigWidth,
          height: bigHeight,
          left: zoom.x - lensLeft - LENS_BORDER - zoom.x * LENS_ZOOM,
          top: zoom.y - lensTop - LENS_BORDER - zoom.y * LENS_ZOOM,
        }}
      />
    </span>
  );
}

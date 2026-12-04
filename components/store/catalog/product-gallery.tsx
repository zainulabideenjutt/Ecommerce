"use client";

import * as React from "react";
import ChevronLeft from "lucide-react/icons/chevron-left";
import ChevronRight from "lucide-react/icons/chevron-right";
import Package from "lucide-react/icons/package";
import RotateCcw from "lucide-react/icons/rotate-ccw";
import X from "lucide-react/icons/x";
import ZoomIn from "lucide-react/icons/zoom-in";
import ZoomOut from "lucide-react/icons/zoom-out";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import type { StorefrontProductImage } from "@/shared/storefront";

export interface ProductGalleryProps {
  images: StorefrontProductImage[];
  productName: string;
}

const MIN_SCALE = 1;
const MAX_SCALE = 3;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function touchDistance(t1: React.Touch, t2: React.Touch): number {
  return Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
}

export function ProductGallery({ images, productName }: ProductGalleryProps) {
  const [activeIndex, setActiveIndex] = React.useState(0);
  const [zoomOpen, setZoomOpen] = React.useState(false);
  const [scale, setScale] = React.useState(1);
  const [offset, setOffset] = React.useState({ x: 0, y: 0 });
  const [canHoverZoom, setCanHoverZoom] = React.useState(false);
  const [hoverZoom, setHoverZoom] = React.useState({ active: false, x: 50, y: 50 });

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

  const resetZoomTransform = React.useCallback(() => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
  }, []);

  const selectIndex = React.useCallback(
    (index: number) => {
      if (count === 0) return;
      const wrapped = ((index % count) + count) % count;
      setActiveIndex(wrapped);
      resetZoomTransform();
    },
    [count, resetZoomTransform],
  );

  const goPrev = React.useCallback(() => selectIndex(safeIndex - 1), [safeIndex, selectIndex]);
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
    const x = clamp(((event.clientX - rect.left) / rect.width) * 100, 0, 100);
    const y = clamp(((event.clientY - rect.top) / rect.height) * 100, 0, 100);
    setHoverZoom({ active: true, x, y });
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
        className="flex aspect-[4/5] w-full flex-col items-center justify-center gap-3 rounded-xl bg-surface-mid text-muted-foreground"
      >
        <Package aria-hidden className="size-12 opacity-60" />
        <p className="text-sm">{t("product.gallery.noImage")}</p>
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
      {/* Main 4:5 portrait frame */}
      <div
        className={cn(
          "group/stage relative aspect-[4/5] w-full overflow-hidden bg-surface-mid sm:rounded-xl",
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
          className="group block size-full cursor-zoom-in focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <img
            src={activeImage.src}
            srcSet={activeImage.srcSet}
            sizes="(min-width: 1024px) 46vw, 100vw"
            alt={activeImage.alt || productName}
            width={activeImage.width ?? 800}
            height={activeImage.height ?? 1000}
            loading="eager"
            decoding="async"
            style={
              isHoverZooming
                ? {
                    transformOrigin: `${hoverZoom.x}% ${hoverZoom.y}%`,
                    transform: "scale(2)",
                  }
                : undefined
            }
            className={cn(
              "size-full object-cover will-change-transform",
              isHoverZooming
                ? "transition-none"
                : "transition-transform duration-150 ease-out motion-reduce:transition-none",
            )}
          />
        </button>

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

        {/* Photo counter, phone carousel dots and the zoom trigger */}
        {count > 1 ? (
          <span className="pointer-events-none absolute top-3 left-3 rounded-full bg-background/85 px-2.5 py-1 text-xs font-medium text-foreground shadow-xs backdrop-blur-xs tabular-nums">
            {safeIndex + 1} / {count}
          </span>
        ) : null}
        {count > 1 ? (
          <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
            <div className="pointer-events-auto inline-flex h-5 items-center rounded-full bg-black/45 px-2 backdrop-blur-xs lg:hidden">
              {images.map((img, index) => {
                const isSelected = index === safeIndex;
                return (
                  <button
                    key={img.id}
                    type="button"
                    onClick={() => selectIndex(index)}
                    aria-label={t("product.gallery.thumbnail", { index: index + 1 })}
                    aria-current={isSelected ? "true" : undefined}
                    className="-mx-1 flex min-h-11 min-w-11 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "size-1.5 rounded-full transition-colors",
                        isSelected ? "bg-white" : "bg-white/50",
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

      {/* Thumbnail strip */}
      {count > 1 ? (
        <div className="flex gap-2 overflow-x-auto px-4 pt-1 pb-1 sm:px-1 lg:order-1 lg:max-h-[38rem] lg:flex-col lg:gap-3 lg:overflow-y-auto lg:p-0.5">
          {images.map((img, index) => {
            const isSelected = index === safeIndex;
            return (
              <button
                key={img.id}
                type="button"
                onClick={() => selectIndex(index)}
                aria-label={t("product.gallery.thumbnail", { index: index + 1 })}
                aria-current={isSelected ? "true" : undefined}
                className={cn(
                  "relative aspect-[4/5] w-14 shrink-0 overflow-hidden rounded-lg bg-surface-mid transition-opacity outline-none focus-visible:ring-3 focus-visible:ring-ring/50 lg:w-full",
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
                  height={img.height ?? 400}
                  loading="lazy"
                  decoding="async"
                  className="size-full object-cover"
                />
              </button>
            );
          })}
        </div>
      ) : null}

      {/* Fullscreen Zoom & Pinch-Zoom Lightbox (FR-4.1) */}
      {zoomOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t("product.gallery.zoom")}
          className="fixed inset-0 z-50 flex flex-col bg-background/95 backdrop-blur-sm"
        >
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
              height={activeImage.height ?? 1280}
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
        </div>
      ) : null}
    </section>
  );
}

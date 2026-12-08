"use client";

import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import GripVertical from "lucide-react/icons/grip-vertical";
import ImageIcon from "lucide-react/icons/image";
import Pencil from "lucide-react/icons/pencil";
import Plus from "lucide-react/icons/plus";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useState } from "react";
import { toast } from "sonner";
import { adminFetch } from "@/client/admin-api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import type { AdminBannerRow } from "@/server/services/home";
import { imageUrl } from "@/shared/images";

const itemId = (id: number) => `banner-${id}`;

// FR-1.1 / FR-A5.2: the hero banner slider, shown as the first card on
// /admin/home-sections. Layout follows the Stitch "Banner slider" card.
// Drag order saves at once (PATCH /banners/order); add/edit use their own pages.

function BannerThumb({ banner }: { banner: AdminBannerRow }) {
  const src = banner.imageKey ? imageUrl(banner.imageKey, 640) : null;
  if (!src) {
    return (
      <div className="flex h-[45px] w-[120px] shrink-0 items-center justify-center rounded-md border border-dashed bg-card text-[11px] text-muted-foreground">
        {t("admin.banners.noPhoto")}
      </div>
    );
  }
  return (
    <div className="h-[45px] w-[120px] shrink-0 overflow-hidden rounded-md border bg-card">
      <img src={src} alt="" width={120} height={45} loading="lazy" className="size-full object-cover" />
    </div>
  );
}

function BannerStatus({ banner }: { banner: AdminBannerRow }) {
  const showing = banner.isActive && Boolean(banner.imageKey);
  return (
    <>
      {!banner.imageKey ? <Badge variant="warning">{t("admin.banners.needsPhoto")}</Badge> : null}
      <Badge variant={showing ? "brand" : "outline"}>
        {showing ? t("admin.banners.status.showing") : t("admin.banners.status.hidden")}
      </Badge>
    </>
  );
}

function SortableBannerRow({ banner }: { banner: AdminBannerRow }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: itemId(banner.id),
  });

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "flex flex-wrap items-center justify-between gap-x-4 gap-y-2 bg-card px-2 py-2 transition-colors hover:bg-muted/60 sm:px-4 sm:py-3",
        isDragging && "relative z-10 opacity-40",
      )}
    >
      <div className="flex min-w-0 flex-1 basis-64 items-center gap-2 sm:gap-3">
        <button
          type="button"
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          aria-label={t("admin.banners.dragAria", { title: banner.title })}
          className="inline-flex size-11 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none active:cursor-grabbing lg:size-7"
        >
          <GripVertical aria-hidden className="size-4" />
        </button>
        <BannerThumb banner={banner} />
        <div className="flex min-w-0 flex-col">
          <span className="truncate text-sm font-medium">{banner.title}</span>
          <span className="truncate text-xs text-muted-foreground">{banner.linkUrl || t("admin.banners.noLink")}</span>
        </div>
      </div>
      <div className="ms-auto flex shrink-0 flex-wrap items-center gap-2 sm:gap-3">
        {banner.mobileImageKey ? <Badge variant="outline">{t("admin.banners.mobilePhoto")}</Badge> : null}
        <BannerStatus banner={banner} />
        <Button variant="outline" size="sm" className="min-h-11 lg:min-h-8" asChild>
          <Link href={`/admin/banners/${banner.id}`} aria-label={`${t("admin.banners.editTitle")}: ${banner.title}`}>
            <Pencil aria-hidden />
            {t("admin.banners.edit")}
          </Link>
        </Button>
      </div>
    </li>
  );
}

export function BannerManager({ banners: initialBanners }: { banners: AdminBannerRow[] }) {
  const router = useRouter();
  const dndId = useId();
  const [banners, setBanners] = useState(initialBanners);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [savingOrder, setSavingOrder] = useState(false);

  useEffect(() => {
    setBanners(initialBanners);
  }, [initialBanners]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const sortableIds = useMemo(() => banners.map((b) => itemId(b.id)), [banners]);
  const draggingBanner = activeId === null ? null : (banners.find((b) => b.id === activeId) ?? null);
  const showing = banners.filter((b) => b.isActive && b.imageKey).length;

  function onDragStart({ active }: DragStartEvent) {
    const id = Number(String(active.id).slice(7));
    if (Number.isInteger(id)) setActiveId(id);
  }

  async function onDragEnd({ active, over }: DragEndEvent) {
    setActiveId(null);
    if (!over || active.id === over.id) return;
    const oldIndex = banners.findIndex((b) => itemId(b.id) === String(active.id));
    const newIndex = banners.findIndex((b) => itemId(b.id) === String(over.id));
    if (oldIndex < 0 || newIndex < 0 || oldIndex === newIndex) return;

    const previous = banners;
    const next = arrayMove(banners, oldIndex, newIndex);
    setBanners(next);
    setSavingOrder(true);
    try {
      const res = await adminFetch<{ banners: AdminBannerRow[] }>("/banners/order", {
        method: "PATCH",
        json: { ids: next.map((b) => b.id) },
      });
      setBanners(res.banners);
      toast.success(t("admin.banners.reordered"));
      router.refresh();
    } catch (e) {
      setBanners(previous);
      toast.error((e as Error).message);
    } finally {
      setSavingOrder(false);
    }
  }

  return (
    <section
      aria-labelledby="banner-slider-title"
      className="flex flex-col gap-5 rounded-xl border bg-card p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 border-b pb-4">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-3">
            <h2 id="banner-slider-title" className="text-lg font-semibold">
              {t("admin.banners.sliderTitle")}
            </h2>
            {banners.length > 0 ? (
              <Badge variant={showing > 0 ? "brand" : "outline"}>
                {t("admin.banners.showingCount", { showing, total: banners.length })}
              </Badge>
            ) : null}
          </div>
          <p className="text-xs text-muted-foreground">{t("admin.banners.sliderHint")}</p>
        </div>
        <Button variant="outline" className="shrink-0" asChild>
          <Link href="/admin/banners/new">
            <Plus aria-hidden />
            {t("admin.banners.add")}
          </Link>
        </Button>
      </div>

      {banners.length === 0 ? (
        <p className="flex items-center gap-2 rounded-xl border border-dashed px-4 py-6 text-sm text-muted-foreground">
          <ImageIcon aria-hidden className="size-4 shrink-0" />
          {t("admin.banners.emptyBody")}
        </p>
      ) : (
        <DndContext
          id={dndId}
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragStart={onDragStart}
          onDragEnd={(e) => void onDragEnd(e)}
          onDragCancel={() => setActiveId(null)}
        >
          <SortableContext items={sortableIds} strategy={verticalListSortingStrategy}>
            <ul
              aria-label={t("admin.banners.sliderTitle")}
              aria-busy={savingOrder || undefined}
              className={cn("flex flex-col divide-y overflow-hidden rounded-xl border transition-opacity", savingOrder && "opacity-75")}
            >
              {banners.map((banner) => (
                <SortableBannerRow key={banner.id} banner={banner} />
              ))}
            </ul>
          </SortableContext>

          <DragOverlay>
            {draggingBanner ? (
              <div className="flex items-center gap-3 rounded-xl border bg-card px-4 py-3 shadow-lg ring-2 ring-brand">
                <GripVertical aria-hidden className="size-4 text-brand" />
                <span className="text-sm font-medium">{draggingBanner.title}</span>
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      )}
    </section>
  );
}

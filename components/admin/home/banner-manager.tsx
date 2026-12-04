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
import Link2 from "lucide-react/icons/link-2";
import Pencil from "lucide-react/icons/pencil";
import Plus from "lucide-react/icons/plus";
import Trash2 from "lucide-react/icons/trash-2";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useState } from "react";
import { toast } from "sonner";
import { adminFetch } from "@/client/admin-api";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import type { AdminBannerRow } from "@/server/services/home";
import { imageUrl } from "@/shared/images";

const itemId = (id: number) => `banner-${id}`;

function BannerThumb({ banner }: { banner: AdminBannerRow }) {
  const src = banner.imageKey
    ? imageUrl(banner.imageKey, 640)
    : banner.mobileImageKey
      ? imageUrl(banner.mobileImageKey, 375)
      : null;

  return (
    <div className="flex h-14 w-24 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-surface-mid">
      {src ? (
        <img
          src={src}
          alt=""
          width={96}
          height={56}
          loading="lazy"
          className="size-full object-cover"
        />
      ) : (
        <ImageIcon aria-hidden className="size-5 text-muted-foreground" />
      )}
    </div>
  );
}

function SortableBannerRow({ banner }: { banner: AdminBannerRow }) {
  const router = useRouter();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: itemId(banner.id),
  });

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-card shadow-card px-3 py-3 transition-opacity sm:px-4",
        isDragging && "opacity-40",
      )}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        aria-label={t("admin.banners.dragAria", { title: banner.title })}
        className="inline-flex size-11 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none active:cursor-grabbing lg:size-8"
      >
        <GripVertical aria-hidden className="size-4" />
      </button>

      <Link
        href={`/admin/banners/${banner.id}`}
        className="group flex min-w-0 flex-1 basis-48 items-center gap-3"
      >
        <BannerThumb banner={banner} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="truncate text-sm font-medium underline-offset-4 group-hover:underline">
              {banner.title}
            </p>
            <Badge variant={banner.isActive ? "success" : "outline"}>
              {banner.isActive ? t("admin.banners.status.active") : t("admin.banners.status.hidden")}
            </Badge>
          </div>
          <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-muted-foreground">
            {banner.linkUrl ? (
              <>
                <Link2 aria-hidden className="size-3 shrink-0" />
                <span className="truncate">{banner.linkUrl}</span>
              </>
            ) : (
              <span>No link</span>
            )}
          </p>
        </div>
      </Link>

      <div className="ms-auto flex shrink-0 items-center gap-1">
        <Button variant="ghost" size="icon" asChild>
          <Link href={`/admin/banners/${banner.id}`} aria-label={`${t("admin.banners.editTitle")}: ${banner.title}`}>
            <Pencil aria-hidden />
          </Link>
        </Button>
        <ConfirmDialog
          trigger={
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`${t("admin.banners.delete")}: ${banner.title}`}
              className="text-muted-foreground hover:text-destructive"
            >
              <Trash2 aria-hidden />
            </Button>
          }
          title={t("admin.banners.deleteTitle")}
          description={t("admin.banners.deleteBody", { title: banner.title })}
          confirmLabel={t("admin.banners.deleteConfirm")}
          pendingLabel="Deleting…"
          danger
          onConfirm={async () => {
            await adminFetch(`/banners/${banner.id}`, { method: "DELETE" });
            toast.success(t("admin.banners.deleted"));
            router.refresh();
          }}
        />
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
  const draggingBanner = activeId === null ? null : banners.find((b) => b.id === activeId) ?? null;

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

  if (banners.length === 0) {
    return (
      <Empty className="bg-surface">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <ImageIcon />
          </EmptyMedia>
          <EmptyTitle>{t("admin.banners.emptyTitle")}</EmptyTitle>
          <EmptyDescription>{t("admin.banners.emptyBody")}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button asChild>
            <Link href="/admin/banners/new">
              <Plus />
              {t("admin.banners.new")}
            </Link>
          </Button>
        </EmptyContent>
      </Empty>
    );
  }

  return (
    <div className="flex flex-col gap-3">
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
            aria-label={t("admin.banners.title")}
            aria-busy={savingOrder || undefined}
            className={cn("flex flex-col gap-3 transition-opacity", savingOrder && "opacity-75")}
          >
            {banners.map((banner) => (
              <SortableBannerRow key={banner.id} banner={banner} />
            ))}
          </ul>
        </SortableContext>

        <DragOverlay>
          {draggingBanner ? (
            <div className="flex items-center gap-3 rounded-xl bg-card shadow-card px-4 py-3 shadow-lg ring-2 ring-brand">
              <GripVertical aria-hidden className="size-4 text-brand" />
              <span className="text-sm font-medium">{draggingBanner.title}</span>
              <Badge variant={draggingBanner.isActive ? "success" : "outline"}>
                {draggingBanner.isActive ? t("admin.banners.status.active") : t("admin.banners.status.hidden")}
              </Badge>
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
    </div>
  );
}

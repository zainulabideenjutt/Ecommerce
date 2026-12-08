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
import ArrowDown from "lucide-react/icons/arrow-down";
import ArrowUp from "lucide-react/icons/arrow-up";
import ExternalLink from "lucide-react/icons/external-link";
import GripVertical from "lucide-react/icons/grip-vertical";
import Info from "lucide-react/icons/info";
import Search from "lucide-react/icons/search";
import X from "lucide-react/icons/x";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useState } from "react";
import { toast } from "sonner";
import { adminFetch, ApiError } from "@/client/admin-api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { t, type MessageKey } from "@/i18n";
import { cn } from "@/lib/utils";
import type { AdminHomePick, AdminHomeSectionRow } from "@/server/services/home";
import { imageUrl } from "@/shared/images";
import { formatPKR } from "@/shared/money";
import {
  homeSectionsUpdateSchema,
  isProductSection,
  type HomeSectionKey,
  type HomeSectionMode,
  type StorefrontCategory,
  type StorefrontProductCard,
} from "@/shared/storefront";

// FR-A5.2: home page sections — order, headings, visibility, item count, and
// which products each product section shows (automatic rule or hand-picked).
// Layout follows the Stitch screen "Admin Home Sections (Dark)".

type SectionDraft = {
  id: number;
  key: HomeSectionKey;
  title: string;
  isActive: boolean;
  itemLimitText: string;
  mode: HomeSectionMode;
  picks: AdminHomePick[];
  preview: StorefrontProductCard[];
  categoryPreview: StorefrontCategory[];
};

type SectionErrors = { title?: string; itemLimit?: string; productIds?: string };

const SECTION_LABEL_KEY: Record<HomeSectionKey, MessageKey> = {
  category_tiles: "admin.homeSections.key.category_tiles",
  featured: "admin.homeSections.key.featured",
  new_arrivals: "admin.homeSections.key.new_arrivals",
  on_sale: "admin.homeSections.key.on_sale",
};

const SECTION_DESC_KEY: Record<HomeSectionKey, MessageKey> = {
  category_tiles: "admin.homeSections.desc.category_tiles",
  featured: "admin.homeSections.desc.featured",
  new_arrivals: "admin.homeSections.desc.new_arrivals",
  on_sale: "admin.homeSections.desc.on_sale",
};

function toDrafts(rows: AdminHomeSectionRow[]): SectionDraft[] {
  return rows.map((row) => ({
    id: row.id,
    key: row.key,
    title: row.title,
    isActive: row.isActive,
    itemLimitText: String(row.itemLimit),
    mode: row.mode,
    picks: row.picks,
    preview: row.preview,
    categoryPreview: row.categoryPreview,
  }));
}

// What gets saved; used to tell whether there are unsaved changes.
function snapshot(sections: SectionDraft[]): string {
  return JSON.stringify(
    sections.map((s) => [s.key, s.title, s.isActive, s.itemLimitText, s.mode, s.picks.map((p) => p.id)]),
  );
}

function StockBadge({ stock, lowStockThreshold }: { stock: number; lowStockThreshold: number }) {
  if (stock <= 0) return <Badge variant="destructive">{t("admin.homeSections.stock.out")}</Badge>;
  if (stock <= lowStockThreshold) {
    return <Badge variant="warning">{t("admin.homeSections.stock.low", { count: stock })}</Badge>;
  }
  return <Badge variant="success">{t("admin.homeSections.stock.in")}</Badge>;
}

function Thumb({ src, className }: { src: string | null; className?: string }) {
  return (
    <div className={cn("aspect-[4/5] shrink-0 overflow-hidden rounded-md border bg-muted", className)}>
      {src ? <img src={src} alt="" loading="lazy" decoding="async" className="size-full object-cover" /> : null}
    </div>
  );
}

// ── Hand-picked product rows ────────────────────────────────────────────────

function SortablePickRow({
  pick,
  overLimit,
  lowStockThreshold,
  onRemove,
}: {
  pick: AdminHomePick;
  overLimit: boolean;
  lowStockThreshold: number;
  onRemove: () => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: pick.id,
  });
  const note = !pick.visible
    ? t("admin.homeSections.pick.hidden")
    : overLimit
      ? t("admin.homeSections.pick.overLimit")
      : null;

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "flex items-center justify-between gap-3 bg-card px-2 py-2 transition-colors hover:bg-muted/60 sm:gap-4 sm:px-4 sm:py-3",
        isDragging && "relative z-10 opacity-60",
      )}
    >
      <div className="flex min-w-0 items-center gap-2 sm:gap-3">
        <button
          type="button"
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          aria-label={t("admin.homeSections.pick.drag", { name: pick.name })}
          className="inline-flex size-11 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none active:cursor-grabbing lg:size-7"
        >
          <GripVertical aria-hidden className="size-4" />
        </button>
        <Thumb
          src={pick.thumbKey ? imageUrl(pick.thumbKey, 320) : null}
          className={cn("w-10", (!pick.visible || overLimit) && "opacity-60")}
        />
        <div className="flex min-w-0 flex-col">
          <span className="truncate text-sm font-medium">{pick.name}</span>
          <div className="flex flex-wrap items-center gap-x-2 text-xs tabular-nums">
            <span className="font-medium">{formatPKR(pick.price)}</span>
            {pick.compareAtPrice ? (
              <span className="text-muted-foreground line-through">{formatPKR(pick.compareAtPrice)}</span>
            ) : null}
            {note ? <span className="text-muted-foreground italic">{note}</span> : null}
          </div>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1 sm:gap-4">
        <span className="hidden sm:inline-flex">
          <StockBadge stock={pick.totalStock} lowStockThreshold={lowStockThreshold} />
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-11 lg:size-8"
          aria-label={t("admin.homeSections.pick.remove", { name: pick.name })}
          onClick={onRemove}
        >
          <X aria-hidden />
        </Button>
      </div>
    </li>
  );
}

type SearchItem = {
  id: number;
  name: string;
  slug: string;
  status: string;
  price: number;
  totalStock: number;
  thumbKey: string | null;
};

function ProductPicker({
  id,
  sectionLabel,
  pickedIds,
  onPick,
}: {
  id: string;
  sectionLabel: string;
  pickedIds: number[];
  onPick: (item: SearchItem) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<SearchItem[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const q = query.trim();
    const timer = setTimeout(() => {
      setLoading(true);
      const params = new URLSearchParams({ pageSize: "20" });
      if (q) params.set("q", q);
      else params.set("status", "published");
      adminFetch<{ items: SearchItem[] }>(`/products?${params.toString()}`)
        .then((res) => {
          if (!cancelled) setItems(res.items);
        })
        .catch(() => {
          if (!cancelled) setItems([]);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query]);

  const available = items.filter((item) => !pickedIds.includes(item.id));

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          aria-label={`${t("admin.homeSections.picker.placeholder")} (${sectionLabel})`}
          className="h-11 w-full min-w-0 justify-start gap-2 font-normal text-muted-foreground lg:h-10"
        >
          <Search aria-hidden className="size-4" />
          <span className="truncate">{t("admin.homeSections.picker.placeholder")}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(28rem,calc(100vw-2rem))] p-0">
        <Command shouldFilter={false}>
          <CommandInput
            placeholder={t("admin.homeSections.picker.search")}
            value={query}
            onValueChange={setQuery}
          />
          <CommandList>
            {loading && available.length === 0 ? (
              <div className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
                <Spinner /> {t("admin.homeSections.picker.loading")}
              </div>
            ) : (
              <CommandEmpty>{t("admin.homeSections.picker.empty")}</CommandEmpty>
            )}
            {available.length > 0 ? (
              <CommandGroup>
                {available.map((item) => (
                  <CommandItem
                    key={item.id}
                    value={String(item.id)}
                    onSelect={() => {
                      onPick(item);
                    }}
                    className="min-h-11 gap-3"
                  >
                    <Thumb src={item.thumbKey ? imageUrl(item.thumbKey, 320) : null} className="w-8" />
                    <span className="min-w-0 flex-1 truncate">{item.name}</span>
                    {item.status !== "published" ? (
                      <Badge variant="outline" className="capitalize">
                        {item.status}
                      </Badge>
                    ) : null}
                    <span className="text-xs text-muted-foreground tabular-nums">{formatPKR(item.price)}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : null}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

function PickList({
  section,
  limit,
  lowStockThreshold,
  onChange,
}: {
  section: SectionDraft;
  limit: number;
  lowStockThreshold: number;
  onChange: (picks: AdminHomePick[]) => void;
}) {
  const dndId = useId();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    const from = section.picks.findIndex((p) => p.id === active.id);
    const to = section.picks.findIndex((p) => p.id === over.id);
    if (from < 0 || to < 0) return;
    onChange(arrayMove(section.picks, from, to));
  }

  if (section.picks.length === 0) {
    return (
      <p className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
        {t("admin.homeSections.picker.none")}
      </p>
    );
  }

  return (
    <DndContext id={dndId} sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
      <SortableContext items={section.picks.map((p) => p.id)} strategy={verticalListSortingStrategy}>
        <ul className="flex flex-col divide-y overflow-hidden rounded-xl border">
          {section.picks.map((pick, i) => (
            <SortablePickRow
              key={pick.id}
              pick={pick}
              overLimit={i >= limit}
              lowStockThreshold={lowStockThreshold}
              onRemove={() => onChange(section.picks.filter((p) => p.id !== pick.id))}
            />
          ))}
        </ul>
      </SortableContext>
    </DndContext>
  );
}

// ── Read-only previews ──────────────────────────────────────────────────────

function EmptyNote({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-center gap-2 rounded-xl border px-4 py-3 text-sm text-muted-foreground">
      <Info aria-hidden className="size-4 shrink-0" />
      {children}
    </p>
  );
}

function ProductPreview({ section }: { section: SectionDraft }) {
  if (section.preview.length === 0) return <EmptyNote>{t("admin.homeSections.emptyAuto")}</EmptyNote>;
  const large = section.key === "on_sale";
  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs font-medium tracking-wider text-muted-foreground uppercase">
        {t("admin.homeSections.showingNow")}
      </p>
      <ul className={cn("grid gap-3", large ? "grid-cols-2 sm:grid-cols-4 sm:gap-4" : "grid-cols-3 sm:grid-cols-4 lg:grid-cols-8")}>
        {section.preview.map((p) => (
          <li key={p.id} className="flex min-w-0 flex-col gap-1.5">
            <div className="relative">
              <Thumb src={p.image?.src ?? null} className="w-full rounded-lg" />
              {p.onSale ? (
                <span className="absolute top-2 left-2 rounded-md bg-destructive-soft px-1.5 py-0.5 text-xs font-semibold text-destructive-soft-foreground">
                  -{p.discountPercent}%
                </span>
              ) : null}
            </div>
            <span className={cn("truncate", large ? "text-sm" : "text-xs")}>{p.name}</span>
            <span className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground tabular-nums">
              <span className={p.onSale ? "text-foreground" : undefined}>{formatPKR(p.effectivePrice)}</span>
              {p.onSale ? <span className="line-through">{formatPKR(p.listPrice)}</span> : null}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function CategoryPreview({ section }: { section: SectionDraft }) {
  return (
    <>
      {section.categoryPreview.length === 0 ? (
        <EmptyNote>{t("admin.homeSections.emptyTiles")}</EmptyNote>
      ) : (
        <ul className="grid grid-cols-3 gap-3 sm:grid-cols-6">
          {section.categoryPreview.map((c) => (
            <li key={c.id} className="flex min-w-0 flex-col gap-2">
              <Thumb src={c.image?.src ?? null} className="w-full rounded-lg" />
              <span className="truncate text-center text-xs font-medium">{c.name}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">{t("admin.homeSections.tilesHint")}</p>
    </>
  );
}

// ── Section card ────────────────────────────────────────────────────────────

// Stitch segmented control: the chosen option is a raised chip, the other plain text.
const segmentClass =
  "min-h-11 rounded-md border border-transparent px-3.5 text-muted-foreground hover:text-foreground data-[state=on]:border-border data-[state=on]:bg-card data-[state=on]:text-foreground data-[state=on]:shadow-xs lg:min-h-8";

function SortableSectionCard({
  section,
  index,
  total,
  errors,
  lowStockThreshold,
  onChange,
  onMove,
}: {
  section: SectionDraft;
  index: number;
  total: number;
  errors: SectionErrors;
  lowStockThreshold: number;
  onChange: (patch: Partial<SectionDraft>) => void;
  onMove: (delta: -1 | 1) => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: section.key,
  });

  const kindLabel = t(SECTION_LABEL_KEY[section.key]);
  const titleId = `home-sec-title-${section.key}`;
  const limitId = `home-sec-limit-${section.key}`;
  const activeId = `home-sec-active-${section.key}`;
  const pickerId = `home-sec-picker-${section.key}`;
  const limit = Number(section.itemLimitText) || 0;
  const productSection = isProductSection(section.key);

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      aria-label={section.title || kindLabel}
      className={cn("flex flex-col gap-5 rounded-xl border bg-card p-4 transition-opacity sm:p-6", isDragging && "opacity-40")}
    >
      {/* Header: order controls, heading, status | items shown, visibility */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b pb-4">
        <div className="flex min-w-0 flex-wrap items-center gap-2 sm:gap-3">
          <button
            type="button"
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            aria-label={t("admin.homeSections.dragAria", { title: section.title || kindLabel })}
            className="inline-flex size-11 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none active:cursor-grabbing lg:size-7"
          >
            <GripVertical aria-hidden className="size-5" />
          </button>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-11 lg:size-7"
              disabled={index === 0}
              aria-label={t("admin.homeSections.moveUp", { section: kindLabel })}
              onClick={() => onMove(-1)}
            >
              <ArrowUp aria-hidden />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-11 lg:size-7"
              disabled={index === total - 1}
              aria-label={t("admin.homeSections.moveDown", { section: kindLabel })}
              onClick={() => onMove(1)}
            >
              <ArrowDown aria-hidden />
            </Button>
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <Input
              id={titleId}
              maxLength={80}
              value={section.title}
              aria-label={t("admin.homeSections.titleAria", { section: kindLabel })}
              aria-invalid={Boolean(errors.title) || undefined}
              aria-describedby={errors.title ? `${titleId}-error` : undefined}
              onChange={(e) => onChange({ title: e.target.value })}
              className="h-11 w-full text-base font-semibold sm:w-56 lg:h-10 lg:text-lg"
            />
            {errors.title ? (
              <p id={`${titleId}-error`} className="text-xs text-destructive">
                {errors.title}
              </p>
            ) : null}
          </div>
          <Badge variant={section.isActive ? "brand" : "outline"}>
            {section.isActive ? t("admin.homeSections.status.visible") : t("admin.homeSections.status.hidden")}
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-4 sm:gap-5">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <label htmlFor={limitId} className="text-xs text-muted-foreground">
                {t("admin.homeSections.field.itemsShown")}
              </label>
              <Input
                id={limitId}
                type="number"
                inputMode="numeric"
                min={4}
                max={24}
                value={section.itemLimitText}
                aria-invalid={Boolean(errors.itemLimit) || undefined}
                aria-describedby={errors.itemLimit ? `${limitId}-error` : undefined}
                onChange={(e) => onChange({ itemLimitText: e.target.value })}
                className="h-11 w-16 text-center lg:h-9"
              />
            </div>
            {errors.itemLimit ? (
              <p id={`${limitId}-error`} className="text-xs text-destructive">
                {errors.itemLimit}
              </p>
            ) : null}
          </div>
          <label htmlFor={activeId} className="flex min-h-11 cursor-pointer items-center gap-2.5 select-none lg:min-h-9">
            <span className="text-sm text-muted-foreground">{t("admin.homeSections.field.show")}</span>
            <Switch id={activeId} checked={section.isActive} onCheckedChange={(checked) => onChange({ isActive: checked })} />
          </label>
        </div>
      </div>

      {productSection ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <ToggleGroup
              aria-label={t("admin.homeSections.mode.label", { section: kindLabel })}
              type="single"
              value={section.mode}
              onValueChange={(value) => {
                if (value) onChange({ mode: value as HomeSectionMode });
              }}
              className="rounded-lg border bg-muted p-1"
            >
              <ToggleGroupItem value="auto" className={segmentClass}>
                {t("admin.homeSections.mode.auto")}
              </ToggleGroupItem>
              <ToggleGroupItem value="manual" className={segmentClass}>
                {t("admin.homeSections.mode.manual")}
              </ToggleGroupItem>
            </ToggleGroup>

            {section.mode === "manual" ? (
              <div className="flex w-full flex-1 items-center gap-3 sm:max-w-md sm:justify-end">
                <div className="min-w-0 flex-1">
                  <ProductPicker
                    id={pickerId}
                    sectionLabel={kindLabel}
                    pickedIds={section.picks.map((p) => p.id)}
                    onPick={(item) =>
                      onChange({
                        picks: [
                          ...section.picks,
                          {
                            id: item.id,
                            name: item.name,
                            slug: item.slug,
                            status: item.status,
                            price: item.price,
                            compareAtPrice: null,
                            totalStock: item.totalStock,
                            thumbKey: item.thumbKey,
                            visible: item.status === "published",
                          },
                        ],
                      })
                    }
                  />
                </div>
                <Badge variant="outline" className="shrink-0 tabular-nums">
                  {t("admin.homeSections.picker.count", { count: section.picks.length, limit })}
                </Badge>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">{t(SECTION_DESC_KEY[section.key])}</p>
            )}
          </div>

          {section.mode === "manual" ? (
            <div className="flex flex-col gap-2">
              <PickList
                section={section}
                limit={limit}
                lowStockThreshold={lowStockThreshold}
                onChange={(picks) => onChange({ picks })}
              />
              {errors.productIds ? (
                <p role="alert" className="text-sm text-destructive">
                  {errors.productIds}
                </p>
              ) : null}
            </div>
          ) : (
            <ProductPreview section={section} />
          )}
        </>
      ) : (
        <CategoryPreview section={section} />
      )}
    </li>
  );
}

// ── Page ────────────────────────────────────────────────────────────────────

export const HOME_SECTIONS_FORM_ID = "home-sections-form";

export function HomeSectionsManager({
  sections: initialSections,
  lowStockThreshold,
}: {
  sections: AdminHomeSectionRow[];
  lowStockThreshold: number;
}) {
  const router = useRouter();
  const dndId = useId();
  const [saved, setSaved] = useState<SectionDraft[]>(() => toDrafts(initialSections));
  const [sections, setSections] = useState<SectionDraft[]>(saved);
  const [activeKey, setActiveKey] = useState<HomeSectionKey | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, SectionErrors>>({});

  useEffect(() => {
    const next = toDrafts(initialSections);
    setSaved(next);
    setSections(next);
  }, [initialSections]);

  const dirty = useMemo(() => snapshot(sections) !== snapshot(saved), [sections, saved]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const sortableIds = useMemo(() => sections.map((s) => s.key), [sections]);
  const draggingSection = activeKey ? (sections.find((s) => s.key === activeKey) ?? null) : null;

  function updateSection(key: HomeSectionKey, patch: Partial<SectionDraft>) {
    setSections((prev) => prev.map((s) => (s.key === key ? { ...s, ...patch } : s)));
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const cur = prev[key];
      return {
        ...prev,
        [key]: {
          title: patch.title !== undefined ? undefined : cur.title,
          itemLimit: patch.itemLimitText !== undefined ? undefined : cur.itemLimit,
          productIds: patch.picks !== undefined || patch.mode !== undefined ? undefined : cur.productIds,
        },
      };
    });
  }

  function moveSection(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= sections.length) return;
    setSections((prev) => arrayMove(prev, index, target));
  }

  function onDragStart({ active }: DragStartEvent) {
    setActiveKey(String(active.id) as HomeSectionKey);
  }

  function onDragEnd({ active, over }: DragEndEvent) {
    setActiveKey(null);
    if (!over || active.id === over.id) return;
    const oldIndex = sections.findIndex((s) => s.key === String(active.id));
    const newIndex = sections.findIndex((s) => s.key === String(over.id));
    if (oldIndex < 0 || newIndex < 0 || oldIndex === newIndex) return;
    setSections((prev) => arrayMove(prev, oldIndex, newIndex));
  }

  function discard() {
    setSections(saved);
    setFieldErrors({});
    setFormError(null);
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);

    const payload = sections.map((s, sortOrder) => {
      const parsedLimit = Number(s.itemLimitText);
      return {
        key: s.key,
        title: s.title,
        isActive: s.isActive,
        sortOrder,
        itemLimit: Number.isInteger(parsedLimit) ? parsedLimit : -1,
        mode: s.mode,
        productIds: s.picks.map((p) => p.id),
      };
    });

    const check = homeSectionsUpdateSchema.safeParse({ sections: payload });
    if (!check.success) {
      const nextFieldErrors: Record<string, SectionErrors> = {};
      for (const issue of check.error.issues) {
        const idx = typeof issue.path[1] === "number" ? issue.path[1] : -1;
        const field = issue.path[2];
        const sec = idx >= 0 ? sections[idx] : undefined;
        if (sec && (field === "title" || field === "itemLimit" || field === "productIds")) {
          nextFieldErrors[sec.key] ??= {};
          nextFieldErrors[sec.key][field] ??= issue.message;
        }
      }
      setFieldErrors(nextFieldErrors);
      setFormError(t("errors.validation"));
      return;
    }

    setFieldErrors({});
    setSaving(true);
    try {
      const res = await adminFetch<{ sections: AdminHomeSectionRow[] }>("/home-sections", {
        method: "PATCH",
        json: { sections: check.data.sections },
      });
      const next = toDrafts(res.sections);
      setSaved(next);
      setSections(next);
      toast.success(t("admin.homeSections.saved"));
      router.refresh();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : t("errors.internal"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form id={HOME_SECTIONS_FORM_ID} noValidate onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-5">
      <DndContext
        id={dndId}
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={() => setActiveKey(null)}
      >
        <SortableContext items={sortableIds} strategy={verticalListSortingStrategy}>
          <ul aria-label={t("admin.homeSections.title")} className="flex flex-col gap-5">
            {sections.map((section, index) => (
              <SortableSectionCard
                key={section.key}
                section={section}
                index={index}
                total={sections.length}
                errors={fieldErrors[section.key] ?? {}}
                lowStockThreshold={lowStockThreshold}
                onChange={(patch) => updateSection(section.key, patch)}
                onMove={(delta) => moveSection(index, delta)}
              />
            ))}
          </ul>
        </SortableContext>

        <DragOverlay>
          {draggingSection ? (
            <div className="flex items-center gap-3 rounded-xl border bg-card px-4 py-3 shadow-lg ring-2 ring-brand">
              <GripVertical aria-hidden className="size-4 text-brand" />
              <span className="text-sm font-medium">{draggingSection.title || t(SECTION_LABEL_KEY[draggingSection.key])}</span>
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      <div className="sticky bottom-0 z-20 -mx-4 border-t bg-background/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur md:bottom-4 md:mx-0 md:rounded-xl md:border">
        <div className="flex items-center justify-between gap-3">
          <p
            role={formError ? "alert" : undefined}
            className={cn("flex items-center gap-2 text-sm", formError ? "text-destructive" : "text-muted-foreground")}
          >
            {formError ? (
              formError
            ) : dirty ? (
              <>
                <span aria-hidden className="size-2 rounded-full bg-warning" />
                {t("admin.homeSections.unsaved")}
              </>
            ) : (
              <span className="hidden sm:inline">{t("admin.homeSections.noChanges")}</span>
            )}
          </p>
          <div className="ms-auto flex items-center gap-2">
            <Button type="button" variant="outline" disabled={!dirty || saving} onClick={discard}>
              {t("admin.homeSections.discard")}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? <Spinner /> : null}
              {saving ? t("admin.homeSections.saving") : t("admin.homeSections.save")}
            </Button>
          </div>
        </div>
      </div>
    </form>
  );
}

export function ViewHomeButton() {
  return (
    <Button variant="outline" asChild>
      <a href="/" target="_blank" rel="noopener noreferrer">
        <ExternalLink aria-hidden />
        {t("admin.homeSections.viewHome")}
      </a>
    </Button>
  );
}

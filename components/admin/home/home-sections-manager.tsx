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
import GripVertical from "lucide-react/icons/grip-vertical";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useState } from "react";
import { toast } from "sonner";
import { adminFetch, ApiError } from "@/client/admin-api";
import { FormField } from "@/components/admin/form-field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { t, type MessageKey } from "@/i18n";
import { cn } from "@/lib/utils";
import type { AdminHomeSectionRow } from "@/server/services/home";
import { homeSectionsUpdateSchema, type HomeSectionKey } from "@/shared/storefront";

type SectionDraft = {
  id: number;
  key: HomeSectionKey;
  title: string;
  isActive: boolean;
  itemLimitText: string;
};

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
  }));
}

function SortableSectionCard({
  section,
  index,
  total,
  errors,
  onChange,
  onMove,
}: {
  section: SectionDraft;
  index: number;
  total: number;
  errors: { title?: string; itemLimit?: string };
  onChange: (patch: Partial<SectionDraft>) => void;
  onMove: (delta: -1 | 1) => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: section.key,
  });

  const headingId = `home-sec-title-${section.key}`;
  const limitId = `home-sec-limit-${section.key}`;
  const activeId = `home-sec-active-${section.key}`;
  const kindLabel = t(SECTION_LABEL_KEY[section.key]);
  const kindDesc = t(SECTION_DESC_KEY[section.key]);

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "rounded-xl border bg-card p-4 transition-opacity",
        isDragging && "opacity-40",
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          <button
            type="button"
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            aria-label={t("admin.homeSections.dragAria", { title: section.title || kindLabel })}
            className="mt-0.5 inline-flex size-11 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none active:cursor-grabbing lg:size-8"
          >
            <GripVertical aria-hidden className="size-4" />
          </button>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold">{kindLabel}</h2>
              <Badge variant={section.isActive ? "success" : "outline"}>
                {section.isActive ? t("admin.banners.status.active") : t("admin.banners.status.hidden")}
              </Badge>
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">{kindDesc}</p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={index === 0}
              aria-label={`Move ${kindLabel} up`}
              onClick={() => onMove(-1)}
            >
              <ArrowUp aria-hidden />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={index === total - 1}
              aria-label={`Move ${kindLabel} down`}
              onClick={() => onMove(1)}
            >
              <ArrowDown aria-hidden />
            </Button>
          </div>

          <label
            htmlFor={activeId}
            className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 text-xs font-medium lg:min-h-8"
          >
            <span>{t("admin.homeSections.field.active")}</span>
            <Switch
              id={activeId}
              checked={section.isActive}
              onCheckedChange={(checked) => onChange({ isActive: checked })}
            />
          </label>
        </div>
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-[1fr_10rem]">
        <FormField
          id={headingId}
          label={t("admin.homeSections.field.heading")}
          errors={errors.title ? [errors.title] : undefined}
        >
          <Input
            id={headingId}
            maxLength={80}
            value={section.title}
            aria-invalid={Boolean(errors.title) || undefined}
            onChange={(e) => onChange({ title: e.target.value })}
          />
        </FormField>

        <FormField
          id={limitId}
          label={t("admin.homeSections.field.limit")}
          hint="4–24"
          errors={errors.itemLimit ? [errors.itemLimit] : undefined}
        >
          <Input
            id={limitId}
            type="number"
            inputMode="numeric"
            min={4}
            max={24}
            value={section.itemLimitText}
            aria-invalid={Boolean(errors.itemLimit) || undefined}
            onChange={(e) => onChange({ itemLimitText: e.target.value })}
          />
        </FormField>
      </div>
    </li>
  );
}

export function HomeSectionsManager({ sections: initialSections }: { sections: AdminHomeSectionRow[] }) {
  const router = useRouter();
  const dndId = useId();
  const [sections, setSections] = useState<SectionDraft[]>(() => toDrafts(initialSections));
  const [activeKey, setActiveKey] = useState<HomeSectionKey | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, { title?: string; itemLimit?: string }>>({});

  useEffect(() => {
    setSections(toDrafts(initialSections));
  }, [initialSections]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const sortableIds = useMemo(() => sections.map((s) => s.key), [sections]);
  const draggingSection = activeKey ? sections.find((s) => s.key === activeKey) ?? null : null;

  function updateSection(key: HomeSectionKey, patch: Partial<SectionDraft>) {
    setSections((prev) => prev.map((s) => (s.key === key ? { ...s, ...patch } : s)));
    if (patch.title !== undefined || patch.itemLimitText !== undefined) {
      setFieldErrors((prev) => {
        if (!prev[key]) return prev;
        const next = { ...prev };
        next[key] = {
          title: patch.title !== undefined ? undefined : prev[key].title,
          itemLimit: patch.itemLimitText !== undefined ? undefined : prev[key].itemLimit,
        };
        return next;
      });
    }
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

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);

    const nextFieldErrors: Record<string, { title?: string; itemLimit?: string }> = {};
    const payload = sections.map((s, sortOrder) => {
      const parsedLimit = Number(s.itemLimitText);
      return {
        key: s.key,
        title: s.title,
        isActive: s.isActive,
        sortOrder,
        itemLimit: Number.isInteger(parsedLimit) ? parsedLimit : -1,
      };
    });

    const check = homeSectionsUpdateSchema.safeParse({ sections: payload });
    if (!check.success) {
      for (const issue of check.error.issues) {
        const idx = typeof issue.path[1] === "number" ? issue.path[1] : -1;
        const field = issue.path[2];
        const sec = idx >= 0 ? sections[idx] : undefined;
        if (sec && (field === "title" || field === "itemLimit")) {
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
      setSections(toDrafts(res.sections));
      toast.success(t("admin.homeSections.saved"));
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) {
        setFormError(err.message);
      } else {
        setFormError(t("errors.internal"));
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-6">
      <DndContext
        id={dndId}
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={() => setActiveKey(null)}
      >
        <SortableContext items={sortableIds} strategy={verticalListSortingStrategy}>
          <ul aria-label={t("admin.homeSections.title")} className="flex flex-col gap-3">
            {sections.map((section, index) => (
              <SortableSectionCard
                key={section.key}
                section={section}
                index={index}
                total={sections.length}
                errors={fieldErrors[section.key] ?? {}}
                onChange={(patch) => updateSection(section.key, patch)}
                onMove={(delta) => moveSection(index, delta)}
              />
            ))}
          </ul>
        </SortableContext>

        <DragOverlay>
          {draggingSection ? (
            <div className="flex items-center gap-3 rounded-xl border bg-card px-4 py-3 shadow-lg ring-2 ring-primary">
              <GripVertical aria-hidden className="size-4 text-primary" />
              <span className="text-sm font-medium">
                {draggingSection.title || t(SECTION_LABEL_KEY[draggingSection.key])}
              </span>
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      <div className="sticky bottom-0 z-20 -mx-4 border-t bg-background/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur md:bottom-4 md:mx-0 md:rounded-xl md:border md:shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <p
            role={formError ? "alert" : undefined}
            className={formError ? "text-sm text-destructive" : "hidden text-sm text-muted-foreground sm:block"}
          >
            {formError ?? "Changes apply to the home page after you save."}
          </p>
          <div className="ms-auto flex items-center gap-2">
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

"use client";

import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import FolderInput from "lucide-react/icons/folder-input";
import FolderTree from "lucide-react/icons/folder-tree";
import FolderUp from "lucide-react/icons/folder-up";
import GripVertical from "lucide-react/icons/grip-vertical";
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
import { cn } from "@/lib/utils";
import type { CategoryRow, CategoryTreeNode } from "@/server/services/taxonomy";
import { imageUrl } from "@/shared/images";

type DragMeta = {
  id: number;
  name: string;
  parentId: number | null;
  hasChildren: boolean;
};

const itemId = (id: number) => `cat-${id}`;
const nestZoneId = (parentId: number) => `nest-${parentId}`;
const ROOT_ZONE_ID = "drop-root";

function Thumb({ path, size = 48 }: { path: string | null; size?: number }) {
  return (
    <div className="shrink-0 overflow-hidden rounded-lg border bg-muted" style={{ width: size, height: size }}>
      {path ? <img src={imageUrl(path, 320)} alt="" width={size} height={size} loading="lazy" className="size-full object-cover" /> : null}
    </div>
  );
}

function flattenTree(tree: CategoryTreeNode[]) {
  const items: Array<{ id: number; parentId: number | null; sortOrder: number }> = [];
  tree.forEach((parent, pi) => {
    items.push({ id: parent.id, parentId: null, sortOrder: pi });
    parent.children.forEach((child, ci) => {
      items.push({ id: child.id, parentId: parent.id, sortOrder: ci });
    });
  });
  return items;
}

function findCategory(tree: CategoryTreeNode[], id: number): { node: CategoryRow; parentId: number | null; hasChildren: boolean } | null {
  for (const p of tree) {
    if (p.id === id) return { node: p, parentId: null, hasChildren: p.children.length > 0 };
    const child = p.children.find((c) => c.id === id);
    if (child) return { node: child, parentId: p.id, hasChildren: false };
  }
  return null;
}

function moveInTree(tree: CategoryTreeNode[], activeId: number, overKey: string): { next: CategoryTreeNode[]; summary: string } | null {
  const found = findCategory(tree, activeId);
  if (!found) return null;

  if (overKey === ROOT_ZONE_ID) {
    if (found.parentId === null) return null;
    const next: CategoryTreeNode[] = tree.map((p) =>
      p.id === found.parentId ? { ...p, children: p.children.filter((c) => c.id !== activeId) } : p,
    );
    next.push({ ...found.node, parentId: null, children: [] });
    return { next, summary: `Moved “${found.node.name}” to main categories` };
  }

  if (overKey.startsWith("nest-")) {
    const targetParentId = Number(overKey.slice(5));
    if (!Number.isInteger(targetParentId) || targetParentId === activeId) return null;
    if (found.hasChildren) return null;
    if (found.parentId === targetParentId) return null;
    const targetParent = tree.find((p) => p.id === targetParentId);
    if (!targetParent) return null;
    const without = tree
      .filter((p) => p.id !== activeId)
      .map((p) => ({ ...p, children: p.children.filter((c) => c.id !== activeId) }));
    const next = without.map((p) =>
      p.id === targetParentId ? { ...p, children: [...p.children, { ...found.node, parentId: targetParentId }] } : p,
    );
    return { next, summary: `Moved “${found.node.name}” inside “${targetParent.name}”` };
  }

  if (!overKey.startsWith("cat-")) return null;
  const overId = Number(overKey.slice(4));
  if (!Number.isInteger(overId) || overId === activeId) return null;
  const target = findCategory(tree, overId);
  if (!target) return null;

  if (found.parentId === null && target.parentId === null) {
    const oldIndex = tree.findIndex((p) => p.id === activeId);
    const newIndex = tree.findIndex((p) => p.id === overId);
    if (oldIndex < 0 || newIndex < 0 || oldIndex === newIndex) return null;
    return { next: arrayMove(tree, oldIndex, newIndex), summary: "Category order saved" };
  }

  if (found.parentId !== null && found.parentId === target.parentId) {
    const next = tree.map((p) => {
      if (p.id !== found.parentId) return p;
      const oldIndex = p.children.findIndex((c) => c.id === activeId);
      const newIndex = p.children.findIndex((c) => c.id === overId);
      if (oldIndex < 0 || newIndex < 0 || oldIndex === newIndex) return p;
      return { ...p, children: arrayMove(p.children, oldIndex, newIndex) };
    });
    return { next, summary: "Sub-category order saved" };
  }

  if (found.parentId !== null) {
    const targetParentId = target.parentId ?? target.node.id;
    if (targetParentId === found.parentId) return null;
    const targetParent = tree.find((p) => p.id === targetParentId);
    if (!targetParent) return null;
    const without = tree.map((p) =>
      p.id === found.parentId ? { ...p, children: p.children.filter((c) => c.id !== activeId) } : p,
    );
    const next = without.map((p) => {
      if (p.id !== targetParentId) return p;
      const moved: CategoryRow = { ...found.node, parentId: targetParentId };
      if (target.parentId !== null) {
        const idx = p.children.findIndex((c) => c.id === overId);
        const copy = [...p.children];
        copy.splice(idx >= 0 ? idx : copy.length, 0, moved);
        return { ...p, children: copy };
      }
      return { ...p, children: [...p.children, moved] };
    });
    return { next, summary: `Moved “${found.node.name}” inside “${targetParent.name}”` };
  }

  if (found.parentId === null && !found.hasChildren && target.parentId !== null) {
    const targetParentId = target.parentId;
    const targetParent = tree.find((p) => p.id === targetParentId);
    if (!targetParent) return null;
    const without = tree.filter((p) => p.id !== activeId);
    const next = without.map((p) => {
      if (p.id !== targetParentId) return p;
      const idx = p.children.findIndex((c) => c.id === overId);
      const copy = [...p.children];
      copy.splice(idx >= 0 ? idx : copy.length, 0, { ...found.node, parentId: targetParentId });
      return { ...p, children: copy };
    });
    return { next, summary: `Moved “${found.node.name}” inside “${targetParent.name}”` };
  }

  return null;
}

function RootDropZone({ visible }: { visible: boolean }) {
  const { setNodeRef, isOver } = useDroppable({ id: ROOT_ZONE_ID });
  if (!visible) return null;
  return (
    <div
      ref={setNodeRef}
      className={cn(
        "mb-3 flex items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-3 text-sm font-medium transition-colors",
        isOver ? "border-primary bg-primary/10 text-primary" : "border-border bg-muted/40 text-muted-foreground",
      )}
    >
      <FolderUp aria-hidden className="size-4" />
      Drop here to make a main category
    </div>
  );
}

function NestDropPill({ parentId, parentName }: { parentId: number; parentName: string }) {
  const { setNodeRef, isOver } = useDroppable({ id: nestZoneId(parentId) });
  return (
    <div
      ref={setNodeRef}
      className={cn(
        "mt-2 flex items-center justify-center gap-2 rounded-lg border border-dashed px-3 py-2 text-xs font-medium transition-colors",
        isOver ? "border-primary bg-primary/10 text-primary" : "border-border bg-muted/40 text-muted-foreground",
      )}
    >
      <FolderInput aria-hidden className="size-3.5" />
      Drop here to move inside {parentName}
    </div>
  );
}

function SortableCategoryRow({ category, sub }: { category: CategoryRow; sub?: boolean }) {
  const router = useRouter();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: itemId(category.id),
  });

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "flex flex-wrap items-center gap-x-2.5 gap-y-1 py-3 transition-opacity",
        sub && "ps-6 sm:ps-12",
        isDragging && "opacity-40",
      )}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        aria-label={`Drag ${category.name}`}
        className="inline-flex size-11 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none active:cursor-grabbing lg:size-8"
      >
        <GripVertical aria-hidden className="size-4" />
      </button>
      <Link href={`/admin/categories/${category.id}`} className="group flex min-w-0 flex-1 basis-40 items-center gap-2.5">
        <Thumb path={category.imagePath} size={sub ? 40 : 48} />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 text-sm font-medium underline-offset-4 group-hover:underline">
            {category.name}
            {!category.isActive ? <Badge variant="outline">Hidden</Badge> : null}
          </p>
          <p className="truncate text-xs text-muted-foreground">
            /{category.slug} · {category.productCount} {category.productCount === 1 ? "product" : "products"}
          </p>
        </div>
      </Link>
      <div className="ms-auto flex shrink-0 items-center gap-1">
        {!sub ? (
          <Button variant="ghost" size="sm" asChild>
            <Link href={`/admin/categories/new?parentId=${category.id}`}>
              <Plus />
              Sub-category
            </Link>
          </Button>
        ) : null}
        <Button variant="ghost" size="icon" asChild>
          <Link href={`/admin/categories/${category.id}`} aria-label={`Edit ${category.name}`}>
            <Pencil aria-hidden />
          </Link>
        </Button>
        <ConfirmDialog
          trigger={
            <Button type="button" variant="ghost" size="icon" aria-label={`Delete ${category.name}`} className="text-muted-foreground hover:text-destructive">
              <Trash2 />
            </Button>
          }
          title={`Delete ${category.name}?`}
          description="This can't be undone. Categories with products or sub-categories can't be deleted; hide them instead."
          confirmLabel="Delete category"
          pendingLabel="Deleting…"
          danger
          onConfirm={async () => {
            await adminFetch(`/categories/${category.id}`, { method: "DELETE" });
            toast.success(`${category.name} deleted`);
            router.refresh();
          }}
        />
      </div>
    </div>
  );
}

export function CategoryManager({ tree: initialTree }: { tree: CategoryTreeNode[] }) {
  const router = useRouter();
  const dndId = useId();
  const [tree, setTree] = useState(initialTree);
  const [dragging, setDragging] = useState<DragMeta | null>(null);
  const [overParentId, setOverParentId] = useState<number | null>(null);
  const [savingOrder, setSavingOrder] = useState(false);

  useEffect(() => {
    setTree(initialTree);
  }, [initialTree]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const allSortableIds = useMemo(
    () => tree.flatMap((p) => [itemId(p.id), ...p.children.map((c) => itemId(c.id))]),
    [tree],
  );

  function onDragStart({ active }: DragStartEvent) {
    const id = Number(String(active.id).slice(4));
    const found = findCategory(tree, id);
    if (!found) return;
    setDragging({ id, name: found.node.name, parentId: found.parentId, hasChildren: found.hasChildren });
  }

  function onDragOver({ over }: DragOverEvent) {
    if (!over || !dragging) {
      setOverParentId(null);
      return;
    }
    const key = String(over.id);
    if (key.startsWith("nest-")) {
      setOverParentId(Number(key.slice(5)));
      return;
    }
    if (key.startsWith("cat-")) {
      const target = findCategory(tree, Number(key.slice(4)));
      if (target && dragging.parentId !== null) {
        const pId = target.parentId ?? target.node.id;
        setOverParentId(pId !== dragging.parentId ? pId : null);
        return;
      }
    }
    setOverParentId(null);
  }

  async function onDragEnd({ over }: DragEndEvent) {
    const meta = dragging;
    setDragging(null);
    setOverParentId(null);
    if (!over || !meta) return;
    const result = moveInTree(tree, meta.id, String(over.id));
    if (!result) return;
    const previous = tree;
    setTree(result.next);
    setSavingOrder(true);
    try {
      const res = await adminFetch<{ categories: CategoryTreeNode[] }>("/categories/reorder", {
        method: "PATCH",
        json: { items: flattenTree(result.next) },
      });
      setTree(res.categories);
      toast.success(result.summary);
      router.refresh();
    } catch (e) {
      setTree(previous);
      toast.error((e as Error).message);
    } finally {
      setSavingOrder(false);
    }
  }

  if (tree.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <FolderTree />
          </EmptyMedia>
          <EmptyTitle>No categories yet</EmptyTitle>
          <EmptyDescription>Add your first one, like “Men” or “Tracksuits”.</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button asChild>
            <Link href="/admin/categories/new">
              <Plus />
              Add your first category
            </Link>
          </Button>
        </EmptyContent>
      </Empty>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {allSortableIds.length > 1 ? (
        <p className="text-sm text-muted-foreground">
          Drag by the handle to reorder, or drop a sub-category into another main category to move it.
        </p>
      ) : null}

      <DndContext
        id={dndId}
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDragEnd={(e) => void onDragEnd(e)}
        onDragCancel={() => {
          setDragging(null);
          setOverParentId(null);
        }}
      >
        <RootDropZone visible={Boolean(dragging && dragging.parentId !== null)} />

        <SortableContext items={allSortableIds} strategy={verticalListSortingStrategy}>
          <ul
            aria-label="Categories"
            aria-busy={savingOrder || undefined}
            className={cn("flex flex-col gap-3 transition-opacity", savingOrder && "opacity-75")}
          >
            {tree.map((parent) => {
              const canNestHere =
                dragging !== null &&
                dragging.id !== parent.id &&
                !dragging.hasChildren &&
                dragging.parentId !== parent.id;
              const highlighted = overParentId === parent.id;

              return (
                <li
                  key={parent.id}
                  className={cn(
                    "rounded-xl border bg-card px-4 transition-all",
                    highlighted && "ring-2 ring-primary bg-primary/5",
                  )}
                >
                  <SortableCategoryRow category={parent} />

                  {canNestHere ? (
                    <div className="pb-3">
                      <NestDropPill parentId={parent.id} parentName={parent.name} />
                    </div>
                  ) : null}

                  {parent.children.length ? (
                    <ul aria-label={`Sub-categories of ${parent.name}`} className="divide-y border-t">
                      {parent.children.map((child) => (
                        <li key={child.id}>
                          <SortableCategoryRow category={child} sub />
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </SortableContext>

        <DragOverlay>
          {dragging ? (
            <div className="flex items-center gap-2.5 rounded-xl border bg-card px-4 py-3 shadow-lg ring-2 ring-primary">
              <GripVertical aria-hidden className="size-4 text-primary" />
              <span className="text-sm font-medium">{dragging.name}</span>
              {dragging.parentId !== null ? <Badge variant="secondary">Sub-category</Badge> : null}
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
    </div>
  );
}

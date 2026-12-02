"use client";

import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
} from "@dnd-kit/core";
import { arrayMove, rectSortingStrategy, SortableContext, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { createContext, useContext, useId, type ComponentProps, type ReactNode } from "react";
import { cn } from "@/lib/utils";

type HandleProps = Pick<ReturnType<typeof useSortable>, "attributes" | "listeners" | "setActivatorNodeRef" | "isDragging">;
const HandleContext = createContext<HandleProps | null>(null);

// Photo grid whose tiles move by a drag handle: pointer, touch (press and hold) or keyboard
// (focus the handle, Space, arrow keys, Space). Screen readers hear each move.
export function SortableGrid({
  keys,
  onReorder,
  itemLabel,
  children,
  className,
  itemClassName,
  "aria-label": ariaLabel,
  "aria-describedby": describedBy,
}: {
  keys: string[];
  onReorder: (keys: string[]) => void;
  itemLabel: (key: string) => string;
  children: (key: string, index: number) => ReactNode;
  className?: string;
  itemClassName?: string;
  "aria-label": string;
  "aria-describedby"?: string;
}) {
  // Stable id so dnd-kit's aria-describedby matches between server and client render.
  const dndId = useId();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const position = (id: string | number) => keys.indexOf(String(id)) + 1;
  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${itemLabel(String(active.id))}. Position ${position(active.id)} of ${keys.length}.`,
    onDragOver: ({ active, over }) => (over ? `${itemLabel(String(active.id))} moved to position ${position(over.id)} of ${keys.length}.` : undefined),
    onDragEnd: ({ active, over }) => (over ? `${itemLabel(String(active.id))} dropped at position ${position(over.id)} of ${keys.length}.` : `${itemLabel(String(active.id))} dropped.`),
    onDragCancel: ({ active }) => `Moving ${itemLabel(String(active.id))} was cancelled.`,
  };

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    onReorder(arrayMove(keys, keys.indexOf(String(active.id)), keys.indexOf(String(over.id))));
  }

  return (
    <DndContext id={dndId} sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd} accessibility={{ announcements }}>
      <SortableContext items={keys} strategy={rectSortingStrategy}>
        <ul aria-label={ariaLabel} aria-describedby={describedBy} className={cn("grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4", className)}>
          {keys.map((key, index) => (
            <SortableTile key={key} id={key} className={itemClassName}>
              {children(key, index)}
            </SortableTile>
          ))}
        </ul>
      </SortableContext>
    </DndContext>
  );
}

function SortableTile({ id, className, children }: { id: string; className?: string; children: ReactNode }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn("relative", isDragging && "z-10 shadow-lg ring-2 ring-primary", className)}
    >
      <HandleContext.Provider value={{ attributes, listeners, setActivatorNodeRef, isDragging }}>{children}</HandleContext.Provider>
    </li>
  );
}

// The drag handle inside a tile.
export function SortableHandle({ className, ...props }: Omit<ComponentProps<"button">, "ref">) {
  const handle = useContext(HandleContext);
  if (!handle) return null;
  return (
    <button
      type="button"
      ref={handle.setActivatorNodeRef}
      {...handle.attributes}
      {...handle.listeners}
      {...props}
      className={cn(
        "inline-flex size-11 cursor-grab touch-none items-center justify-center rounded-md bg-background/90 text-foreground shadow-sm backdrop-blur-sm",
        "hover:bg-background focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none active:cursor-grabbing",
        handle.isDragging && "bg-primary text-primary-foreground",
        className,
      )}
    />
  );
}

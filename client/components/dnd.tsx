import {
  type DragEndEvent,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type { ReactNode } from "react";
import type { DragProps } from "./ItemRow";

// The shared pointer sensor for every drag surface: a 4px activation threshold
// so a plain click still opens / selects the row instead of starting a drag.
// Used by the vertical lists below AND the kanban/horizon DragDropGrid.
export function useDragSensors() {
  return useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
  );
}

// The DndContext wiring shared by every vertical drag-to-reorder list (the
// board List, the DailyTask pane, the detail page's subitems): the pointer
// sensor above plus the "dropped on another row → reorder(dragId, targetId)"
// drag-end mapping. Spread the result onto <DndContext>.
export function useVerticalDndList(
  onReorder: (dragId: string, targetId: string) => void,
) {
  const sensors = useDragSensors();
  const onDragEnd = (e: DragEndEvent) => {
    const { active, over } = e;
    if (over && active.id !== over.id) {
      onReorder(String(active.id), String(over.id));
    }
  };
  return { sensors, onDragEnd };
}

// One sortable row's dnd-kit wiring as a render prop: adapts `useSortable` to
// the `DragProps` bundle the row components accept (a component, not a hook,
// so it can sit inside a list's `.map`). Shared by the board List, the
// DailyTask pane and the detail page's subitems.
export function SortableDragWrapper({
  id,
  children,
}: {
  id: string;
  children: (drag: DragProps) => ReactNode;
}) {
  const {
    setNodeRef,
    setActivatorNodeRef,
    attributes,
    listeners,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });

  return children({
    setNodeRef,
    setActivatorNodeRef,
    attributes,
    listeners,
    style: { transform: CSS.Transform.toString(transform), transition },
    isDragging,
  });
}

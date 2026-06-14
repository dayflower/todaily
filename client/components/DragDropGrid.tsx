import type {
  DraggableAttributes,
  DraggableSyntheticListeners,
} from "@dnd-kit/core";
import {
  closestCorners,
  DndContext,
  type DragEndEvent,
  type DragOverEvent,
  DragOverlay,
  type DragStartEvent,
  PointerSensor,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type { CSSProperties, ReactNode } from "react";
import { useEffect, useState } from "react";
import type { TaskItem } from "../domain/types";

// The shared drag-and-drop board behind KanbanView (columns = Status) and
// HorizonView (columns = Horizon). It owns the DnD skeleton — column derivation,
// the optimistic cross-/within-column reorder, and the single minimal move
// emitted on drop — parameterized by the column dimension `T`. Item and overlay
// rendering are delegated to render props so each board keeps its own card/row,
// handlers, cursor wiring, and per-item lookups (subStats / parentCrumb).

// The drag bundle handed to a rendered item — structurally the CardDragProps /
// RowDragProps that ItemCard / HorizonRow accept.
export interface ItemDragProps {
  setNodeRef: (el: HTMLElement | null) => void;
  attributes: DraggableAttributes;
  listeners: DraggableSyntheticListeners;
  style: CSSProperties;
  isDragging: boolean;
}

interface DragDropGridProps<T extends string> {
  items: TaskItem[];
  /** The columns, in display order (STATUS_ORDER / HORIZON_ORDER). */
  columnKeys: readonly T[];
  /** The column an item belongs to, or null to omit it (e.g. archived). */
  columnOf: (item: TaskItem) => T | null;
  /** The column header label (STATUS_LABEL / HORIZON_LABEL). */
  labelOf: (col: T) => string;
  /** The column's top-border accent classes (STATUS_STYLE / HORIZON_STYLE). */
  columnClassOf: (col: T) => string;
  /** Move an item to `toColumn`, before `beforeId` (or after `afterId` when it's
   *  last in the column). One minimal move. */
  onMoveItem: (
    id: string,
    toColumn: T,
    beforeId: string | null,
    afterId: string | null,
  ) => void;
  /** Render one sortable item (the host wires its card/row, handlers, cursor). */
  renderItem: (item: TaskItem, drag: ItemDragProps) => ReactNode;
  /** Render the floating drag preview for the active item. */
  renderOverlay: (item: TaskItem) => ReactNode;
  /** Outer scroll container classes (Kanban scrolls x; Horizon doesn't). */
  outerClassName: string;
  /** The columns row classes (Kanban is min-w-max; Horizon fills width). */
  rowClassName: string;
  /** A single column's outer classes (Kanban is fixed w-72; Horizon flexes). */
  columnClassName: string;
  /** A column body's classes (item spacing / overflow differ per board). */
  columnBodyClassName: string;
}

function SortableItem({
  id,
  item,
  renderItem,
}: {
  id: string;
  item: TaskItem;
  renderItem: (item: TaskItem, drag: ItemDragProps) => ReactNode;
}) {
  const {
    setNodeRef,
    attributes,
    listeners,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });
  return renderItem(item, {
    setNodeRef,
    attributes,
    listeners,
    style: { transform: CSS.Transform.toString(transform), transition },
    isDragging,
  });
}

function Column<T extends string>({
  column,
  ids,
  byId,
  label,
  accentClass,
  bodyClassName,
  columnClassName,
  renderItem,
}: {
  column: T;
  ids: string[];
  byId: Map<string, TaskItem>;
  label: string;
  accentClass: string;
  bodyClassName: string;
  columnClassName: string;
  renderItem: (item: TaskItem, drag: ItemDragProps) => ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: column });
  return (
    <div className={columnClassName}>
      <div
        className={`flex items-center justify-between border-t-4 ${accentClass} rounded-t bg-slate-50 px-3 py-2`}
      >
        <span className="text-sm font-semibold text-slate-700">{label}</span>
        <span className="text-xs text-slate-400">{ids.length}</span>
      </div>
      <div
        ref={setNodeRef}
        className={[
          bodyClassName,
          isOver ? "bg-primary-50" : "bg-slate-50/50",
        ].join(" ")}
      >
        <SortableContext items={ids} strategy={verticalListSortingStrategy}>
          {ids.map((id) => {
            const item = byId.get(id);
            if (!item) return null;
            return (
              <SortableItem
                key={id}
                id={id}
                item={item}
                renderItem={renderItem}
              />
            );
          })}
        </SortableContext>
        {ids.length === 0 && (
          <p className="text-center text-xs text-slate-300 py-6">—</p>
        )}
      </div>
    </div>
  );
}

export function DragDropGrid<T extends string>({
  items,
  columnKeys,
  columnOf,
  labelOf,
  columnClassOf,
  onMoveItem,
  renderItem,
  renderOverlay,
  outerClassName,
  rowClassName,
  columnClassName,
  columnBodyClassName,
}: DragDropGridProps<T>) {
  type Cols = Record<T, string[]>;

  const buildCols = (src: TaskItem[]): Cols => {
    const cols = {} as Cols;
    for (const c of columnKeys) cols[c] = [];
    for (const it of src) {
      const c = columnOf(it);
      if (c) cols[c].push(it.id);
    }
    return cols;
  };

  const byId = new Map(items.map((it) => [it.id, it]));
  const [cols, setCols] = useState<Cols>(() => buildCols(items));
  const [activeId, setActiveId] = useState<string | null>(null);

  // Re-derive columns from props whenever we're not mid-drag. The column config
  // (columnKeys / columnOf) is static per board, so only items / activeId drive
  // this — buildCols closes over the rest.
  // biome-ignore lint/correctness/useExhaustiveDependencies: columns are static per board.
  useEffect(() => {
    if (!activeId) setCols(buildCols(items));
  }, [items, activeId]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
  );

  const isColumnId = (id: string): id is T =>
    (columnKeys as readonly string[]).includes(id);

  const containerOf = (id: string, source: Cols): T | null => {
    if (isColumnId(id)) return id;
    return columnKeys.find((c) => source[c].includes(id)) ?? null;
  };

  const onDragStart = (e: DragStartEvent) => setActiveId(String(e.active.id));

  const onDragOver = (e: DragOverEvent) => {
    const { active, over } = e;
    if (!over) return;
    const activeId = String(active.id);
    const overId = String(over.id);
    const from = containerOf(activeId, cols);
    const to = containerOf(overId, cols);
    if (!from || !to || from === to) return;

    setCols((prev) => {
      const fromIds = prev[from].filter((id) => id !== activeId);
      const overIds = prev[to];
      const overIndex = isColumnId(overId)
        ? overIds.length
        : overIds.indexOf(overId);
      const insertAt = overIndex < 0 ? overIds.length : overIndex;
      const toIds = [
        ...overIds.slice(0, insertAt),
        activeId,
        ...overIds.slice(insertAt),
      ];
      return { ...prev, [from]: fromIds, [to]: toIds };
    });
  };

  const onDragEnd = (e: DragEndEvent) => {
    const { active, over } = e;
    const id = String(active.id);
    let finalCols = cols;

    if (over) {
      const overId = String(over.id);
      const container = containerOf(id, cols);
      const overContainer = containerOf(overId, cols);
      if (container && overContainer && container === overContainer) {
        const arr = cols[container];
        const fromIdx = arr.indexOf(id);
        const toIdx = isColumnId(overId) ? arr.length - 1 : arr.indexOf(overId);
        if (toIdx >= 0 && fromIdx !== toIdx) {
          finalCols = { ...cols, [container]: arrayMove(arr, fromIdx, toIdx) };
          setCols(finalCols);
        }
      }
    }

    const container = containerOf(id, finalCols);
    if (container) {
      const arr = finalCols[container];
      const idx = arr.indexOf(id);
      onMoveItem(id, container, arr[idx + 1] ?? null, arr[idx - 1] ?? null);
    }
    setActiveId(null);
  };

  const activeItem = activeId ? byId.get(activeId) : null;

  return (
    <div className={outerClassName}>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDragEnd={onDragEnd}
        onDragCancel={() => setActiveId(null)}
      >
        <div className={rowClassName}>
          {columnKeys.map((column) => (
            <Column
              key={column}
              column={column}
              ids={cols[column]}
              byId={byId}
              label={labelOf(column)}
              accentClass={columnClassOf(column)}
              bodyClassName={columnBodyClassName}
              columnClassName={columnClassName}
              renderItem={renderItem}
            />
          ))}
        </div>
        <DragOverlay>
          {activeItem ? renderOverlay(activeItem) : null}
        </DragOverlay>
      </DndContext>
    </div>
  );
}

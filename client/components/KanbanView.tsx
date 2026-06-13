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
import { useEffect, useState } from "react";
import type { SubStat } from "../domain/selectors";
import {
  type Size,
  STATUS_LABEL,
  STATUS_ORDER,
  type Status,
  type TaskItem,
} from "../domain/types";
import { STATUS_STYLE } from "../lib/visuals";
import { ItemCard } from "./ItemCard";

type Cols = Record<Status, string[]>;

interface Handlers {
  onOpen: (id: string) => void;
  onChangeStatus: (id: string, s: Status) => void;
  onChangeSize: (id: string, s: Size) => void;
  onToggleStar: (id: string) => void;
}

interface Props extends Handlers {
  items: TaskItem[];
  // childId → parent item, for a subtask card's breadcrumb (the parent may live
  // on another horizon, so it isn't in this board's item set).
  parentById: Map<string, TaskItem>;
  subStats: Map<string, SubStat>;
  subItems: Map<string, TaskItem[]>;
  // Move a card to `toStatus`, positioned before `beforeId` (or after
  // `afterId` when it's last in the column). One minimal move.
  onMoveCard: (
    id: string,
    toStatus: Status,
    beforeId: string | null,
    afterId: string | null,
  ) => void;
  // Keyboard cursor (PLAN-KEYBOARD Phase C): the cursored card id + a callback to
  // move the cursor when a pointer lands on a card.
  cursorId?: string | null;
  onCursorTo?: (id: string) => void;
}

function buildCols(items: TaskItem[]): Cols {
  const cols = {} as Cols;
  for (const s of STATUS_ORDER) cols[s] = [];
  for (const it of items) cols[it.status].push(it.id);
  return cols;
}

function SortableCard({
  item,
  subStats,
  subItems,
  parentCrumb,
  handlers,
  isCursor,
  onCursorTo,
}: {
  item: TaskItem;
  subStats?: SubStat;
  subItems?: TaskItem[];
  parentCrumb?: { id: string; title: string } | null;
  handlers: Handlers;
  isCursor?: boolean;
  onCursorTo?: (id: string) => void;
}) {
  const {
    setNodeRef,
    attributes,
    listeners,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: item.id });
  return (
    <ItemCard
      item={item}
      subStats={subStats}
      subItems={subItems}
      parentCrumb={parentCrumb}
      isCursor={isCursor}
      onCursorTo={onCursorTo}
      drag={{
        setNodeRef,
        attributes,
        listeners,
        style: { transform: CSS.Transform.toString(transform), transition },
        isDragging,
      }}
      {...handlers}
    />
  );
}

function Column({
  status,
  ids,
  byId,
  parentById,
  subStats,
  subItems,
  handlers,
  cursorId,
  onCursorTo,
}: {
  status: Status;
  ids: string[];
  byId: Map<string, TaskItem>;
  parentById: Map<string, TaskItem>;
  subStats: Map<string, SubStat>;
  subItems: Map<string, TaskItem[]>;
  handlers: Handlers;
  cursorId?: string | null;
  onCursorTo?: (id: string) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  return (
    <div className="w-72 flex flex-col">
      <div
        className={`flex items-center justify-between border-t-4 ${STATUS_STYLE[status].column} rounded-t bg-slate-50 px-3 py-2`}
      >
        <span className="text-sm font-semibold text-slate-700">
          {STATUS_LABEL[status]}
        </span>
        <span className="text-xs text-slate-400">{ids.length}</span>
      </div>
      <div
        ref={setNodeRef}
        className={[
          "flex-1 space-y-2 rounded-b p-2 transition-colors",
          isOver ? "bg-primary-50" : "bg-slate-50/50",
        ].join(" ")}
      >
        <SortableContext items={ids} strategy={verticalListSortingStrategy}>
          {ids.map((id) => {
            const item = byId.get(id);
            if (!item) return null;
            const parent = parentById.get(id);
            return (
              <SortableCard
                key={id}
                item={item}
                subStats={subStats.get(id)}
                subItems={subItems.get(id)}
                parentCrumb={
                  parent ? { id: parent.id, title: parent.title } : null
                }
                handlers={handlers}
                isCursor={id === cursorId}
                onCursorTo={onCursorTo}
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

export function KanbanView({
  items,
  parentById,
  subStats,
  subItems,
  onMoveCard,
  cursorId,
  onCursorTo,
  ...handlers
}: Props) {
  const byId = new Map(items.map((it) => [it.id, it]));
  const [cols, setCols] = useState<Cols>(() => buildCols(items));
  const [activeId, setActiveId] = useState<string | null>(null);

  // Re-derive columns from props whenever we're not mid-drag.
  useEffect(() => {
    if (!activeId) setCols(buildCols(items));
  }, [items, activeId]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
  );

  const containerOf = (id: string, source: Cols): Status | null => {
    if ((STATUS_ORDER as string[]).includes(id)) return id as Status;
    return STATUS_ORDER.find((s) => source[s].includes(id)) ?? null;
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
      const overIndex = (STATUS_ORDER as string[]).includes(overId)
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
        const toIdx = (STATUS_ORDER as string[]).includes(overId)
          ? arr.length - 1
          : arr.indexOf(overId);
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
      onMoveCard(id, container, arr[idx + 1] ?? null, arr[idx - 1] ?? null);
    }
    setActiveId(null);
  };

  const activeItem = activeId ? byId.get(activeId) : null;

  return (
    <div className="h-full overflow-x-auto px-4 py-4">
      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDragEnd={onDragEnd}
        onDragCancel={() => setActiveId(null)}
      >
        <div className="flex gap-4 min-w-max h-full">
          {STATUS_ORDER.map((status) => (
            <Column
              key={status}
              status={status}
              ids={cols[status]}
              byId={byId}
              parentById={parentById}
              subStats={subStats}
              subItems={subItems}
              handlers={handlers}
              cursorId={cursorId}
              onCursorTo={onCursorTo}
            />
          ))}
        </div>
        <DragOverlay>
          {activeItem ? (
            <ItemCard
              item={activeItem}
              subStats={subStats.get(activeItem.id)}
              subItems={subItems.get(activeItem.id)}
              onOpen={() => {}}
              onChangeStatus={() => {}}
              onChangeSize={() => {}}
              onToggleStar={() => {}}
            />
          ) : null}
        </DragOverlay>
      </DndContext>
    </div>
  );
}

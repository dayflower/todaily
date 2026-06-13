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
  type ActiveHorizon,
  HORIZON_LABEL,
  HORIZON_ORDER,
  type Horizon,
  type Size,
  type Status,
  type TaskItem,
} from "../domain/types";
import { HORIZON_STYLE } from "../lib/visuals";
import { HorizonRow } from "./HorizonRow";

type Cols = Record<Horizon, string[]>;

interface Handlers {
  onOpen: (id: string) => void;
  onChangeStatus: (id: string, s: Status) => void;
  onChangeSize: (id: string, s: Size) => void;
  onToggleStar: (id: string) => void;
  onToggleDone: (id: string) => void;
}

interface Props extends Handlers {
  items: TaskItem[];
  // childId → parent item, for a subtask row's breadcrumb (only relevant when
  // the board includes subtasks; the parent may sit in another column).
  parentById: Map<string, TaskItem>;
  subStats: Map<string, SubStat>;
  subItems: Map<string, TaskItem[]>;
  // Move a row to `toHorizon`, positioned before `beforeId` (or after `afterId`
  // when it's last in the column). One minimal move.
  onMoveHorizon: (
    id: string,
    toHorizon: Horizon,
    beforeId: string | null,
    afterId: string | null,
  ) => void;
}

function buildCols(items: TaskItem[]): Cols {
  const cols = {} as Cols;
  for (const h of HORIZON_ORDER) cols[h] = [];
  // Archived items never appear on the board; skip defensively.
  for (const it of items)
    if (it.horizon !== "archived") cols[it.horizon].push(it.id);
  return cols;
}

function SortableRow({
  item,
  subStats,
  subItems,
  parentCrumb,
  handlers,
}: {
  item: TaskItem;
  subStats?: SubStat;
  subItems?: TaskItem[];
  parentCrumb?: { id: string; title: string } | null;
  handlers: Handlers;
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
    <HorizonRow
      item={item}
      subStats={subStats}
      subItems={subItems}
      parentCrumb={parentCrumb}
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
  horizon,
  ids,
  byId,
  parentById,
  subStats,
  subItems,
  handlers,
}: {
  horizon: ActiveHorizon;
  ids: string[];
  byId: Map<string, TaskItem>;
  parentById: Map<string, TaskItem>;
  subStats: Map<string, SubStat>;
  subItems: Map<string, TaskItem[]>;
  handlers: Handlers;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: horizon });
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div
        className={`flex items-center justify-between border-t-4 ${HORIZON_STYLE[horizon].column} rounded-t bg-slate-50 px-3 py-2`}
      >
        <span className="text-sm font-semibold text-slate-700">
          {HORIZON_LABEL[horizon]}
        </span>
        <span className="text-xs text-slate-400">{ids.length}</span>
      </div>
      <div
        ref={setNodeRef}
        className={[
          "flex-1 space-y-1.5 overflow-y-auto rounded-b p-2 transition-colors",
          isOver ? "bg-primary-50" : "bg-slate-50/50",
        ].join(" ")}
      >
        <SortableContext items={ids} strategy={verticalListSortingStrategy}>
          {ids.map((id) => {
            const item = byId.get(id);
            if (!item) return null;
            const parent = parentById.get(id);
            return (
              <SortableRow
                key={id}
                item={item}
                subStats={subStats.get(id)}
                subItems={subItems.get(id)}
                parentCrumb={
                  parent ? { id: parent.id, title: parent.title } : null
                }
                handlers={handlers}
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

export function HorizonView({
  items,
  parentById,
  subStats,
  subItems,
  onMoveHorizon,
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

  const containerOf = (id: string, source: Cols): Horizon | null => {
    if ((HORIZON_ORDER as string[]).includes(id)) return id as Horizon;
    return HORIZON_ORDER.find((h) => source[h].includes(id)) ?? null;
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
      const overIndex = (HORIZON_ORDER as string[]).includes(overId)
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
        const toIdx = (HORIZON_ORDER as string[]).includes(overId)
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
      onMoveHorizon(id, container, arr[idx + 1] ?? null, arr[idx - 1] ?? null);
    }
    setActiveId(null);
  };

  const activeItem = activeId ? byId.get(activeId) : null;

  return (
    <div className="h-full px-4 py-4">
      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDragEnd={onDragEnd}
        onDragCancel={() => setActiveId(null)}
      >
        <div className="flex h-full gap-4">
          {HORIZON_ORDER.map((horizon) => (
            <Column
              key={horizon}
              horizon={horizon}
              ids={cols[horizon]}
              byId={byId}
              parentById={parentById}
              subStats={subStats}
              subItems={subItems}
              handlers={handlers}
            />
          ))}
        </div>
        <DragOverlay>
          {activeItem ? (
            <HorizonRow
              item={activeItem}
              subStats={subStats.get(activeItem.id)}
              subItems={subItems.get(activeItem.id)}
              onOpen={() => {}}
              onChangeStatus={() => {}}
              onChangeSize={() => {}}
              onToggleStar={() => {}}
              onToggleDone={() => {}}
            />
          ) : null}
        </DragOverlay>
      </DndContext>
    </div>
  );
}

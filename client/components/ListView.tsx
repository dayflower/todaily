import {
  DndContext,
  type DragEndEvent,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { listTree, type SubStat } from "../domain/selectors";
import type { Horizon, Item, Size, Status } from "../domain/types";
import { detailFirstLine } from "../lib/visuals";
import { ItemRow } from "./ItemRow";

interface RowHandlers {
  onOpen: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onToggleDone: (id: string) => void;
  onChangeStatus: (id: string, s: Status) => void;
  onChangeHorizon: (id: string, h: Horizon) => void;
  onChangeSize: (id: string, s: Size) => void;
  onToggleStar: (id: string) => void;
  onDelete: (id: string) => void;
  // No per-item archive: archiving happens only at end-of-day now
  // (PLAN-FILE-STORAGE Phase 6). `ItemRow.onArchive` stays optional and unset.
}

interface Props extends RowHandlers {
  items: Item[];
  expanded: Set<string>;
  subStats: Map<string, SubStat>;
  subItems: Map<string, Item[]>;
  onToggleExpand: (id: string) => void;
  onReorder: (dragId: string, targetId: string) => void;
}

// A single top-level row wired into dnd-kit sortable.
function SortableRow({
  item,
  expandable,
  expanded,
  onToggleExpand,
  subStats,
  subItems,
  handlers,
}: {
  item: Item;
  expandable: boolean;
  expanded: boolean;
  onToggleExpand: () => void;
  subStats?: SubStat;
  subItems?: Item[];
  handlers: RowHandlers;
}) {
  const {
    setNodeRef,
    setActivatorNodeRef,
    attributes,
    listeners,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: item.id });

  return (
    <ItemRow
      item={item}
      isChild={false}
      expandable={expandable}
      expanded={expanded}
      onToggleExpand={onToggleExpand}
      subStats={subStats}
      subItems={subItems}
      drag={{
        setNodeRef,
        setActivatorNodeRef,
        attributes,
        listeners,
        style: { transform: CSS.Transform.toString(transform), transition },
        isDragging,
      }}
      {...handlers}
    />
  );
}

export function ListView({
  items,
  expanded,
  subStats,
  subItems,
  onToggleExpand,
  onReorder,
  ...handlers
}: Props) {
  const tree = listTree(items);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
  );

  const onDragEnd = (e: DragEndEvent) => {
    const { active, over } = e;
    if (over && active.id !== over.id) {
      onReorder(String(active.id), String(over.id));
    }
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-4">
      <DndContext sensors={sensors} onDragEnd={onDragEnd}>
        <SortableContext
          items={tree.map((n) => n.item.id)}
          strategy={verticalListSortingStrategy}
        >
          <div className="space-y-0.5">
            {tree.map((node) => {
              const isExpanded = expanded.has(node.item.id);
              const expandable =
                node.children.length > 0 || !!node.item.description;
              return (
                <div key={node.item.id}>
                  <SortableRow
                    item={node.item}
                    expandable={expandable}
                    expanded={isExpanded}
                    onToggleExpand={() => onToggleExpand(node.item.id)}
                    subStats={subStats.get(node.item.id)}
                    subItems={subItems.get(node.item.id)}
                    handlers={handlers}
                  />

                  {isExpanded && (
                    <div className="mb-1">
                      {node.item.description &&
                        (() => {
                          const { firstLine, hasMore } = detailFirstLine(
                            node.item.description,
                          );
                          return (
                            <p className="ml-[5.5rem] mr-2 mb-1 whitespace-pre-wrap rounded bg-slate-50 px-3 py-2 text-xs text-slate-500">
                              {firstLine}
                              {hasMore && (
                                <>
                                  {"\n"}
                                  <span className="text-slate-400">…</span>
                                </>
                              )}
                            </p>
                          );
                        })()}
                      {node.children.map((c) => (
                        <ItemRow
                          key={c.id}
                          item={c}
                          isChild
                          expandable={false}
                          expanded={false}
                          onToggleExpand={() => {}}
                          {...handlers}
                        />
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </SortableContext>
      </DndContext>
      {tree.length === 0 && (
        <p className="text-center text-slate-400 py-12">No items</p>
      )}
    </div>
  );
}

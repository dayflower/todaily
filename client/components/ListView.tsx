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
import { useEffect, useRef, useState } from "react";
import type { BoardNode, SubStat } from "../domain/selectors";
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
  nodes: BoardNode[];
  expanded: Set<string>;
  subStats: Map<string, SubStat>;
  subItems: Map<string, Item[]>;
  onToggleExpand: (id: string) => void;
  onReorder: (dragId: string, targetId: string) => void;
  // Inline add row — controlled by the parent (FAB lives outside the scroll
  // container in BoardPane so it stays fixed at the corner while content scrolls).
  quickAdding?: boolean;
  onQuickAdd?: (title: string) => void;
  onQuickAddDone?: () => void;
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
  nodes,
  expanded,
  subStats,
  subItems,
  onToggleExpand,
  onReorder,
  quickAdding,
  onQuickAdd,
  onQuickAddDone,
  ...handlers
}: Props) {
  const [addDraft, setAddDraft] = useState("");
  const addRowRef = useRef<HTMLDivElement>(null);

  // Reset draft and scroll the add row into view whenever the FAB opens it.
  useEffect(() => {
    if (quickAdding) {
      setAddDraft("");
      addRowRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    }
  }, [quickAdding]);

  // Only top-level rows reorder; detached cross-horizon child rows are static.
  const sortableIds = nodes
    .filter((n) => n.parent === null)
    .map((n) => n.item.id);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
  );

  const onDragEnd = (e: DragEndEvent) => {
    const { active, over } = e;
    if (over && active.id !== over.id) {
      onReorder(String(active.id), String(over.id));
    }
  };

  const commitAdd = () => {
    const t = addDraft.trim();
    if (t) onQuickAdd?.(t);
    onQuickAddDone?.();
  };
  const cancelAdd = () => onQuickAddDone?.();

  if (nodes.length === 0 && !quickAdding) {
    return (
      <div className="flex h-full items-center justify-center">
        <p className="text-slate-400">No items</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-4">
      <DndContext sensors={sensors} onDragEnd={onDragEnd}>
        <SortableContext
          items={sortableIds}
          strategy={verticalListSortingStrategy}
        >
          <div className="space-y-0.5">
            {nodes.map((node) => {
              // A detached cross-horizon child: a static row carrying a
              // breadcrumb back to its project (no nesting, not draggable).
              if (node.parent) {
                return (
                  <ItemRow
                    key={node.item.id}
                    item={node.item}
                    isChild={false}
                    expandable={false}
                    expanded={false}
                    onToggleExpand={() => {}}
                    subStats={subStats.get(node.item.id)}
                    subItems={subItems.get(node.item.id)}
                    parentCrumb={{
                      id: node.parent.id,
                      title: node.parent.title,
                    }}
                    {...handlers}
                  />
                );
              }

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
                                <span className="text-slate-400"> …</span>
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
                          // A child on another horizon than its project is
                          // flagged with a horizon pill (SPEC §3.4).
                          showHorizonPill={c.horizon !== node.item.horizon}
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

      {/* Inline add row — shown when the FAB is activated. Placeholders mirror
          ItemRow's left-side elements so the input aligns with other titles. */}
      {quickAdding && (
        <div
          ref={addRowRef}
          className="mt-1 flex items-center gap-2 rounded-lg px-2 py-1.5 ring-1 ring-primary-300"
        >
          <span className="size-4 shrink-0" />
          <span className="size-4 shrink-0" />
          <span className="size-4 shrink-0" />
          <span className="size-5 shrink-0 rounded border-2 border-slate-200" />
          <span className="w-20 shrink-0" />
          <input
            // biome-ignore lint/a11y/noAutofocus: add row is user-initiated via FAB
            autoFocus
            spellCheck={false}
            placeholder="New item…"
            value={addDraft}
            onChange={(e) => setAddDraft(e.target.value)}
            onBlur={commitAdd}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) commitAdd();
              if (e.key === "Escape") cancelAdd();
            }}
            className="min-w-0 flex-1 bg-transparent text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none"
          />
        </div>
      )}
    </div>
  );
}

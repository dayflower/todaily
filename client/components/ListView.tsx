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
import type { BoardNode, SubStat } from "../domain/selectors";
import type { Horizon, Size, Status, TodoItem } from "../domain/types";
import { detailFirstLine } from "../lib/visuals";
import { ItemRow } from "./ItemRow";
import { MarkdownEditor } from "./MarkdownEditor";

interface RowHandlers {
  onOpen: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onToggleDone: (id: string) => void;
  onChangeStatus: (id: string, s: Status) => void;
  onChangeHorizon: (id: string, h: Horizon) => void;
  onChangeSize: (id: string, s: Size) => void;
  onToggleStar: (id: string) => void;
  onToggleUrgent: (id: string) => void;
  onToggleImportant: (id: string) => void;
  onDelete: (id: string) => void;
  onAddSubitem: (id: string) => void;
  // No per-item archive: archiving happens only at end-of-day now.
  // `ItemRow.onArchive` stays optional and unset.
}

interface Props extends RowHandlers {
  nodes: BoardNode[];
  expanded: Set<string>;
  subStats: Map<string, SubStat>;
  subItems: Map<string, TodoItem[]>;
  onToggleExpand: (id: string) => void;
  onReorder: (dragId: string, targetId: string) => void;
  // ID of a freshly created item that should start in editing mode.
  editingItemId?: string | null;
  onEditingItemDone?: () => void;
  // Keyboard cursor: the cursored row id + a callback to
  // move the cursor when a pointer lands on a row.
  cursorId?: string | null;
  onCursorTo?: (id: string) => void;
  // Keyboard menu open signal: routed to the targeted
  // row's status / horizon control so `s` / `v` open them.
  menuSignal?: { id: string; kind: "status" | "horizon"; n: number } | null;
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
  initialEditing,
  onInitialEditDone,
  isCursor,
  onCursorTo,
  menuSignal,
}: {
  item: TodoItem;
  expandable: boolean;
  expanded: boolean;
  onToggleExpand: () => void;
  subStats?: SubStat;
  subItems?: TodoItem[];
  handlers: RowHandlers;
  initialEditing?: boolean;
  onInitialEditDone?: () => void;
  isCursor?: boolean;
  onCursorTo?: (id: string) => void;
  menuSignal?: { id: string; kind: "status" | "horizon"; n: number } | null;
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
      initialEditing={initialEditing}
      onInitialEditDone={onInitialEditDone}
      isCursor={isCursor}
      onCursorTo={onCursorTo}
      menuSignal={menuSignal}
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
  editingItemId,
  onEditingItemDone,
  cursorId,
  onCursorTo,
  menuSignal,
  ...handlers
}: Props) {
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

  if (nodes.length === 0) {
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
                    isCursor={node.item.id === cursorId}
                    onCursorTo={onCursorTo}
                    menuSignal={menuSignal}
                    {...handlers}
                  />
                );
              }

              const isExpanded = expanded.has(node.item.id);
              const expandable =
                node.children.length > 0 || !!node.item.description;
              return (
                // The `view-transition-name` lets the one-shot "sort done to
                // bottom" reorder animate: the whole top-level node (row + its
                // expanded subtree) slides to its new slot. Inert during drag
                // (dnd-kit animates that) and on every other render — only a
                // `startViewTransition`-wrapped update animates it.
                <div
                  key={node.item.id}
                  style={{ viewTransitionName: `row-${node.item.id}` }}
                >
                  <SortableRow
                    item={node.item}
                    expandable={expandable}
                    expanded={isExpanded}
                    onToggleExpand={() => onToggleExpand(node.item.id)}
                    subStats={subStats.get(node.item.id)}
                    subItems={subItems.get(node.item.id)}
                    handlers={handlers}
                    initialEditing={node.item.id === editingItemId}
                    onInitialEditDone={
                      node.item.id === editingItemId
                        ? onEditingItemDone
                        : undefined
                    }
                    isCursor={node.item.id === cursorId}
                    onCursorTo={onCursorTo}
                    menuSignal={menuSignal}
                  />

                  {isExpanded && (
                    <div className="mb-1">
                      {node.item.description &&
                        (() => {
                          const { firstLine, hasMore } = detailFirstLine(
                            node.item.description,
                          );
                          // Render the one-line detail preview as Markdown
                          // (read-only), matching how DetailPage / the timeline
                          // render bodies. The trailing "…" hint is appended to
                          // the Markdown source so it stays inline with the
                          // rendered first line instead of wrapping below it.
                          return (
                            <div className="ml-[5.5rem] mr-2 mb-1 rounded bg-slate-50 px-3 py-2">
                              <MarkdownEditor
                                key={`detail-${node.item.id}`}
                                value={hasMore ? `${firstLine} …` : firstLine}
                                editable={false}
                                bordered={false}
                                minHeight="0"
                                textClassName="text-xs text-slate-500"
                              />
                            </div>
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
                          // flagged with a horizon pill (SPEC#sub-todos).
                          showHorizonPill={c.horizon !== node.item.horizon}
                          // A freshly quick-added subitem starts in edit mode.
                          initialEditing={c.id === editingItemId}
                          onInitialEditDone={
                            c.id === editingItemId
                              ? onEditingItemDone
                              : undefined
                          }
                          isCursor={c.id === cursorId}
                          onCursorTo={onCursorTo}
                          menuSignal={menuSignal}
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
    </div>
  );
}

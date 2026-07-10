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
import { ArrowDownToLine, ChevronRight, SquareStar } from "lucide-react";
import { useState } from "react";
import { useSpellCheck } from "../contexts/SpellCheckContext";
import type { ItemOps, TodoItem } from "../domain/types";
import { ItemRow } from "./ItemRow";
import { StatusPill } from "./StatusPill";
import { Tooltip } from "./Tooltip";

interface Props {
  item: TodoItem;
  subItems: TodoItem[];
  onAddSubitem: (parentId: string, text: string) => void;
  onReorderSubitems: (dragId: string, targetId: string) => void;
  // One-shot: sink finished subitems to the bottom (open → done → dropped
  // bands), mirroring the List pane's sort-done action (SPEC#sub-todos).
  onSortDoneToBottom: (parentId: string) => void;
  // One-shot: raise starred subitems to the top, mirroring the List pane's
  // sort-starred action (SPEC#sub-todos).
  onSortStarredToTop: (parentId: string) => void;
  onPromote: (id: string) => void;
  onOpen: (id: string) => void;
  itemOps: ItemOps;
  readOnly?: boolean;
}

// One subitem row wired into dnd-kit sortable, so the parent's subitems can be
// reordered by drag (SPEC#sub-todos). Mirrors ListView's SortableRow.
function SortableSubitem({
  child,
  parent,
  onOpen,
  onPromote,
  itemOps,
}: {
  child: TodoItem;
  parent: TodoItem;
  onOpen: (id: string) => void;
  onPromote: (id: string) => void;
  itemOps: ItemOps;
}) {
  const {
    setNodeRef,
    setActivatorNodeRef,
    attributes,
    listeners,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: child.id });

  return (
    <ItemRow
      item={child}
      isChild={false}
      expandable={false}
      expanded={false}
      onToggleExpand={() => {}}
      drag={{
        setNodeRef,
        setActivatorNodeRef,
        attributes,
        listeners,
        style: { transform: CSS.Transform.toString(transform), transition },
        isDragging,
      }}
      // Flag a subitem scheduled on a different horizon than its parent
      // (SPEC#sub-todos), matching the board's nested-child pill.
      showHorizonPill={child.horizon !== parent.horizon}
      onOpen={onOpen}
      onRename={itemOps.onRename}
      onToggleDone={itemOps.onToggleDone}
      onChangeStatus={itemOps.onChangeStatus}
      onChangeHorizon={itemOps.onChangeHorizon}
      onChangeSize={itemOps.onChangeSize}
      onToggleStar={itemOps.onToggleStar}
      onToggleUrgent={itemOps.onToggleUrgent}
      onToggleImportant={itemOps.onToggleImportant}
      onDelete={itemOps.onDelete}
      onPromote={onPromote}
    />
  );
}

// Collapsible Subitems section of the detail page: a read-only text list for
// archived items, editable ItemRows otherwise, plus the inline add field.
export function DetailSubitems({
  item,
  subItems,
  onAddSubitem,
  onReorderSubitems,
  onSortDoneToBottom,
  onSortStarredToTop,
  onPromote,
  onOpen,
  itemOps,
  readOnly = false,
}: Props) {
  // Start expanded only when there are subitems; collapse by default otherwise.
  const [subitemsCollapsed, setSubitemsCollapsed] = useState(
    subItems.length === 0,
  );
  // Drag-to-reorder among siblings only (a 4px threshold so a click still
  // opens the row), mirroring the board's top-level sortable list.
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
  );
  const onDragEnd = (e: DragEndEvent) => {
    const { active, over } = e;
    if (over && active.id !== over.id) {
      onReorderSubitems(String(active.id), String(over.id));
    }
  };
  // Offer the sink action whenever any finished (done/dropped) subitem exists
  // (clicking when already in band order is a harmless no-op). Mirrors App's
  // `canSortDone`.
  const canSort = subItems.some(
    (c) => c.status === "done" || c.status === "dropped",
  );
  // Offer the raise action whenever any starred subitem exists (clicking when
  // already sorted is a harmless no-op). Mirrors App's `canSortStarred`.
  const canSortStarred = subItems.some((c) => c.starred);

  return (
    <section>
      <div className="mb-1 flex items-center gap-1">
        <button
          type="button"
          onClick={() => setSubitemsCollapsed((c) => !c)}
          className="flex items-center gap-1 text-xs font-semibold uppercase text-slate-400 transition-colors hover:text-slate-600"
        >
          <ChevronRight
            size={12}
            className={[
              "transition-transform",
              subitemsCollapsed ? "" : "rotate-90",
            ].join(" ")}
          />
          Subitems
          {subItems.length > 0 && (
            <span className="font-normal normal-case">({subItems.length})</span>
          )}
        </button>
        {/* One-shot "sink finished to bottom" — shown only when expanded and
            editable, and only when it would move something. A one-shot action
            (not a toggle), matching the List pane's toolbar button. */}
        {!subitemsCollapsed && !readOnly && canSort && (
          <Tooltip label="Sort finished to bottom">
            <button
              type="button"
              onClick={() => onSortDoneToBottom(item.id)}
              aria-label="Sort finished to bottom"
              className="grid size-6 place-items-center rounded text-slate-400 transition-colors duration-150 hover:bg-slate-100 hover:text-slate-600 active:scale-95"
            >
              <ArrowDownToLine size={14} />
            </button>
          </Tooltip>
        )}
        {/* One-shot "raise starred to top" — mirror of the sink action, shown
            only when expanded, editable, and it would move something. */}
        {!subitemsCollapsed && !readOnly && canSortStarred && (
          <Tooltip label="Sort starred to top">
            <button
              type="button"
              onClick={() => onSortStarredToTop(item.id)}
              aria-label="Sort starred to top"
              className="grid size-6 place-items-center rounded text-slate-400 transition-colors duration-150 hover:bg-slate-100 hover:text-slate-600 active:scale-95"
            >
              <SquareStar size={14} />
            </button>
          </Tooltip>
        )}
      </div>
      {subitemsCollapsed ? null : subItems.length === 0 ? (
        <p className="text-sm text-slate-400">None</p>
      ) : readOnly ? (
        <div className="space-y-0.5">
          {subItems.map((c) => (
            <div
              key={c.id}
              className="flex items-center gap-2 px-2 py-1.5 text-sm"
            >
              <StatusPill status={c.status} readOnly />
              <span
                className={
                  c.status === "done" || c.status === "dropped"
                    ? "text-slate-400 line-through"
                    : "text-slate-600"
                }
              >
                {c.title}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <DndContext sensors={sensors} onDragEnd={onDragEnd}>
          <SortableContext
            items={subItems.map((c) => c.id)}
            strategy={verticalListSortingStrategy}
          >
            <div className="space-y-0.5">
              {subItems.map((c) => (
                <SortableSubitem
                  key={c.id}
                  child={c}
                  parent={item}
                  onOpen={onOpen}
                  onPromote={onPromote}
                  itemOps={itemOps}
                />
              ))}
            </div>
          </SortableContext>
        </DndContext>
      )}
      {/* Inline add field — top-level items only: a subitem cannot have its
          own subitems (SPEC#sub-todos), and archived items are read-only. */}
      {!subitemsCollapsed && !readOnly && item.parentId == null && (
        <SubitemAdder parentId={item.id} onAdd={onAddSubitem} />
      )}
    </section>
  );
}

// Inline subitem add field at the foot of the Subitems list. A textarea so a
// `- [ ]` checklist can be pasted for bulk add, but it behaves like a one-liner:
// Enter sends, Shift+Enter inserts a newline (mirrors the Composer). The field
// is cleared and kept focused after each send for rapid entry.
function SubitemAdder({
  parentId,
  onAdd,
}: {
  parentId: string;
  onAdd: (parentId: string, text: string) => void;
}) {
  const spellCheck = useSpellCheck();
  const [draft, setDraft] = useState("");
  const commit = () => {
    const text = draft.trim();
    if (text) onAdd(parentId, text);
    setDraft("");
  };
  return (
    <textarea
      rows={1}
      spellCheck={spellCheck}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        // Skip while an IME composition is active so confirming a
        // Japanese/CJK conversion with Enter doesn't submit the subitem.
        if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
          e.preventDefault();
          commit();
        }
      }}
      placeholder="Add subitem…  (Shift+Enter for a checklist)"
      className="mt-1 w-full resize-none rounded border border-transparent px-2 py-1.5 text-sm text-slate-600 hover:border-slate-200 focus:border-primary-300 focus:outline-none"
    />
  );
}

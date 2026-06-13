import type {
  DraggableAttributes,
  DraggableSyntheticListeners,
} from "@dnd-kit/core";
import {
  AlignLeft,
  Archive,
  ArrowUpFromLine,
  ArrowUpRight,
  CalendarRange,
  Check,
  ChevronDown,
  ChevronRight,
  CornerDownRight,
  GripVertical,
  ListChecks,
  ListTree,
  Trash2,
} from "lucide-react";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import type { SubStat } from "../domain/selectors";
import {
  HORIZON_LABEL,
  HORIZON_ORDER,
  type Horizon,
  type Item,
  type Size,
  type Status,
} from "../domain/types";
import { ageLabel, daysSince, formatDate } from "../lib/visuals";
import { DetailPreview, SubItemList, useHoverPopover } from "./HoverCard";
import { KebabMenu } from "./KebabMenu";
import { SizePill } from "./SizePill";
import { StarButton } from "./StarButton";
import { StatusPill } from "./StatusPill";
import { TagChips } from "./TagChips";
import { Tooltip } from "./Tooltip";

export interface DragProps {
  setNodeRef: (el: HTMLElement | null) => void;
  setActivatorNodeRef: (el: HTMLElement | null) => void;
  attributes: DraggableAttributes;
  listeners: DraggableSyntheticListeners;
  style: CSSProperties;
  isDragging: boolean;
}

interface Props {
  item: Item;
  isChild: boolean;
  expandable: boolean;
  expanded: boolean;
  onToggleExpand: () => void;
  onOpen: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onToggleDone: (id: string) => void;
  onChangeStatus: (id: string, s: Status) => void;
  onChangeHorizon: (id: string, h: Horizon) => void;
  onChangeSize: (id: string, s: Size) => void;
  onToggleStar: (id: string) => void;
  onDelete: (id: string) => void;
  onArchive?: (id: string) => void;
  // Quick-add an empty subitem from the overflow menu (SPEC §3.4). Offered only
  // for a top-level item, since sub-todos are single-level (a child can't nest).
  onAddSubitem?: (id: string) => void;
  // Promote a subtask to a top-level item (clears `parentId`). Offered in the
  // overflow menu only for an item that has a parent (SPEC §3.4).
  onPromote?: (id: string) => void;
  subStats?: SubStat;
  subItems?: Item[];
  drag?: DragProps;
  // Show the item's own horizon as an inline pill — set on a nested child whose
  // horizon differs from its parent's, so a Today subtask stands out under a
  // Someday project (SPEC §3.4).
  showHorizonPill?: boolean;
  // Parent context for a cross-horizon child shown on its own horizon tab (or a
  // Kanban child card): a breadcrumb back to the project. `null`/absent = none.
  parentCrumb?: { id: string; title: string } | null;
  // Start the row in editing mode immediately (used for freshly created items
  // and the `Enter`/`e` keyboard rename, PLAN-KEYBOARD Phase A). The row enters
  // edit mode both on mount and when this flips false→true on an already-mounted
  // row. When editing ends, `onInitialEditDone` is called so the parent can clear
  // its "this row is being edited" state.
  initialEditing?: boolean;
  onInitialEditDone?: () => void;
  // Keyboard cursor (PLAN-KEYBOARD Layer 2): `isCursor` draws the focus ring;
  // `onCursorTo` reports a pointer landing on this row so the cursor follows.
  isCursor?: boolean;
  onCursorTo?: (id: string) => void;
  // Keyboard menu open signal (PLAN-KEYBOARD Phase B): when it targets this row,
  // the bumped counter opens the status menu (`s`) or the kebab's horizon
  // submenu (`v`) in roving mode. Routed to the matching control below.
  menuSignal?: { id: string; kind: "status" | "horizon"; n: number } | null;
}

export function ItemRow({
  item,
  isChild,
  expandable,
  expanded,
  onToggleExpand,
  onOpen,
  onRename,
  onToggleDone,
  onChangeStatus,
  onChangeHorizon,
  onChangeSize,
  onToggleStar,
  onDelete,
  onArchive,
  onAddSubitem,
  onPromote,
  subStats,
  subItems,
  drag,
  showHorizonPill,
  parentCrumb,
  initialEditing,
  onInitialEditDone,
  isCursor,
  onCursorTo,
  menuSignal,
}: Props) {
  const done = item.status === "done";
  // Per-control keyboard open signals: only the targeted menu on this row sees a
  // bumped counter (PLAN-KEYBOARD Phase B); the rest stay at 0 (never open).
  const statusMenuSignal =
    menuSignal && menuSignal.id === item.id && menuSignal.kind === "status"
      ? menuSignal.n
      : 0;
  const horizonMenuSignal =
    menuSignal && menuSignal.id === item.id && menuSignal.kind === "horizon"
      ? menuSignal.n
      : 0;
  const waitingDays =
    item.status === "waiting"
      ? daysSince(item.waitingSince ?? item.updatedAt)
      : 0;
  const hasDetail = item.description.trim() !== "";

  const [editing, setEditing] = useState(initialEditing ?? false);
  const [draft, setDraft] = useState(item.title);

  // Enter edit mode when `initialEditing` flips false→true on an already-mounted
  // row — the `Enter`/`e` keyboard rename path (PLAN-KEYBOARD Phase A). The mount
  // case is covered by `useState` above; the ref guards against re-entering when
  // an unrelated prop (e.g. a reconciled `item.title`) re-runs this effect.
  const wasInitialEditing = useRef(initialEditing ?? false);
  useEffect(() => {
    if (initialEditing && !wasInitialEditing.current) {
      setDraft(item.title);
      setEditing(true);
    }
    wasInitialEditing.current = initialEditing ?? false;
  }, [initialEditing, item.title]);

  const titleHover = useHoverPopover(item.title, { whenTruncated: true });
  const detailHover = useHoverPopover(
    <DetailPreview text={item.description} />,
  );
  const subHover = useHoverPopover(<SubItemList items={subItems ?? []} />);

  const startEdit = () => {
    setDraft(item.title);
    setEditing(true);
  };
  const finishEdit = () => {
    setEditing(false);
    onInitialEditDone?.();
  };
  const commit = () => {
    const t = draft.trim();
    if (!t) {
      // Freshly created item with no title typed — clean it up.
      if (item.title === "") onDelete(item.id);
      finishEdit();
      return;
    }
    if (t !== item.title) onRename(item.id, t);
    finishEdit();
  };

  return (
    <div
      ref={drag?.setNodeRef}
      style={drag?.style}
      // The keyboard cursor (PLAN-KEYBOARD Layer 2) follows the pointer: hovering
      // or clicking the row reports it upward via `onCursorTo`. The id attribute
      // lets App scroll the cursored row into view after an arrow move.
      data-cursor-id={item.id}
      onMouseEnter={() => onCursorTo?.(item.id)}
      // Clicking the row's empty space opens the detail page (mirrors the
      // Kanban card). Clicks on interactive controls (buttons/inputs, the drag
      // handle) are let through untouched, so the title still renames in place.
      onClick={(e) => {
        onCursorTo?.(item.id);
        if (
          (e.target as HTMLElement).closest("button,input,[data-drag-handle]")
        )
          return;
        onOpen(item.id);
      }}
      className={[
        "group flex cursor-cell items-center gap-2 rounded-lg px-2 py-1.5",
        isCursor
          ? "bg-primary-50/40 ring-1 ring-primary-300"
          : "hover:bg-slate-50",
        isChild ? "ml-7" : "",
        drag?.isDragging ? "opacity-50" : "",
      ].join(" ")}
    >
      {/* drag handle (top-level only) */}
      {drag ? (
        <Tooltip label="Drag to reorder">
          <span
            ref={drag.setActivatorNodeRef}
            {...drag.attributes}
            {...drag.listeners}
            data-drag-handle
            className="cursor-grab text-slate-300 group-hover:text-slate-400"
          >
            <GripVertical size={16} />
          </span>
        </Tooltip>
      ) : (
        <span className="w-4" />
      )}

      {/* expand / collapse */}
      {expandable ? (
        <Tooltip label={expanded ? "Collapse subtasks" : "Expand subtasks"}>
          <button
            type="button"
            onClick={onToggleExpand}
            className="cursor-pointer text-slate-400 hover:text-slate-600"
          >
            {expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
          </button>
        </Tooltip>
      ) : (
        <span className="w-4" />
      )}

      <StarButton on={item.starred} onToggle={() => onToggleStar(item.id)} />

      {/* checkbox: quick done toggle */}
      <Tooltip label={done ? "Mark as not done" : "Mark as done"}>
        <button
          type="button"
          onClick={() => onToggleDone(item.id)}
          className={[
            "size-5 shrink-0 cursor-pointer rounded border-2 grid place-items-center transition-colors duration-150 active:scale-90",
            done
              ? "bg-primary-500 border-primary-500 text-white"
              : "border-slate-300 hover:border-slate-400",
          ].join(" ")}
        >
          {done && (
            <Check size={14} strokeWidth={3} className="animate-check-pop" />
          )}
        </button>
      </Tooltip>

      <StatusPill
        status={item.status}
        onChange={(s) => onChangeStatus(item.id, s)}
        openSignal={statusMenuSignal}
      />

      {/* parent breadcrumb — a cross-horizon child keeps its project context */}
      {parentCrumb && (
        <button
          type="button"
          onClick={() => onOpen(parentCrumb.id)}
          title={`In ${parentCrumb.title}`}
          className="flex max-w-[10rem] shrink-0 items-center gap-0.5 truncate text-xs text-slate-400 hover:text-slate-600 hover:underline"
        >
          <CornerDownRight size={12} className="shrink-0" />
          <span className="truncate">{parentCrumb.title}</span>
        </button>
      )}

      {/* title — click to rename in place */}
      {editing ? (
        <input
          // biome-ignore lint/a11y/noAutofocus: editing is user-initiated by clicking the title
          autoFocus
          spellCheck={false}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) commit();
            if (e.key === "Escape") {
              if (item.title === "") onDelete(item.id);
              finishEdit();
            }
          }}
          className="flex-1 rounded border border-primary-300 px-1 py-0.5 text-slate-800 focus:outline-none"
        />
      ) : (
        <button
          {...titleHover.triggerProps}
          type="button"
          onClick={startEdit}
          className={[
            // Sized to its text (not flex-1) so only the title itself is the
            // click-to-rename target; the leftover row space opens detail.
            "block min-w-0 max-w-full cursor-text truncate rounded border border-transparent px-1 py-0.5 text-left transition-colors duration-150",
            done ? "line-through text-slate-400" : "text-slate-800",
          ].join(" ")}
        >
          {item.title}
        </button>
      )}
      {titleHover.popover}

      {/* spacer: fills the gap so the meta block stays right-aligned, and its
          empty area opens the detail page via the row's onClick. Omitted while
          editing, where the input already takes flex-1. */}
      {!editing && <div className="flex-1 self-stretch" />}

      {/* meta: indicators → waiting → tags → size → horizon → age */}
      <div className="flex items-center gap-2 text-xs text-slate-400">
        {hasDetail && (
          <span {...detailHover.triggerProps} className="shrink-0">
            <AlignLeft size={13} aria-label="has details" />
            {detailHover.popover}
          </span>
        )}
        {subStats && subStats.total > 0 && (
          <span
            {...subHover.triggerProps}
            className={[
              "flex shrink-0 items-center gap-0.5",
              subStats.done === subStats.total ? "text-emerald-600" : "",
            ].join(" ")}
          >
            <ListChecks size={13} />
            {subStats.done}/{subStats.total}
            {subHover.popover}
          </span>
        )}
        {item.status === "waiting" && (
          <span className="shrink-0 text-amber-600">
            {waitingDays}d waiting
          </span>
        )}
        <TagChips tags={item.tags} />
        {showHorizonPill && item.horizon !== "archived" && (
          <span className="shrink-0 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-slate-500">
            {HORIZON_LABEL[item.horizon]}
          </span>
        )}
        <SizePill size={item.size} onChange={(s) => onChangeSize(item.id, s)} />
        {/* age doubles as a link to the full detail page */}
        <button
          type="button"
          onClick={() => onOpen(item.id)}
          title={formatDate(item.updatedAt)}
          className="w-12 cursor-pointer rounded text-right hover:text-slate-600 hover:underline"
        >
          {ageLabel(item.updatedAt)}
        </button>
      </div>

      {/* overflow menu: horizon + open detail */}
      <KebabMenu
        openSubmenuSignal={horizonMenuSignal}
        items={[
          {
            kind: "submenu",
            label: "Horizon",
            icon: CalendarRange,
            current: item.horizon,
            options: HORIZON_ORDER.map((h) => ({
              value: h,
              label: HORIZON_LABEL[h],
            })),
            onSelect: (v) => onChangeHorizon(item.id, v as Horizon),
          },
          {
            kind: "action",
            label: "Open detail",
            icon: ArrowUpRight,
            onSelect: () => onOpen(item.id),
          },
          // Add subitem is offered only for a top-level item (SPEC §3.4):
          // sub-todos are single-level, so a child can't gain children.
          ...(onAddSubitem && item.parentId == null
            ? [
                {
                  kind: "action" as const,
                  label: "Add subitem",
                  icon: ListTree,
                  onSelect: () => onAddSubitem(item.id),
                },
              ]
            : []),
          // Promote is offered only for a subtask (SPEC §3.4): detaches it into
          // a top-level item by clearing its parent.
          ...(onPromote && item.parentId != null
            ? [
                {
                  kind: "action" as const,
                  label: "Promote to top level",
                  icon: ArrowUpFromLine,
                  onSelect: () => onPromote(item.id),
                },
              ]
            : []),
          // Archive is only offered for completed items (SPEC §3.3).
          ...(onArchive && done
            ? [
                {
                  kind: "action" as const,
                  label: "Archive",
                  icon: Archive,
                  onSelect: () => onArchive(item.id),
                },
              ]
            : []),
          {
            kind: "action",
            label: "Delete",
            icon: Trash2,
            danger: true,
            onSelect: () => {
              if (window.confirm(`Delete "${item.title}"?`)) onDelete(item.id);
            },
          },
        ]}
      />
    </div>
  );
}

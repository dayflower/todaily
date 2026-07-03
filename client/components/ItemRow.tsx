import type {
  DraggableAttributes,
  DraggableSyntheticListeners,
} from "@dnd-kit/core";
import {
  AlignLeft,
  Archive,
  ArrowUpFromLine,
  ArrowUpRight,
  CalendarClock,
  CalendarRange,
  ChevronDown,
  ChevronRight,
  CornerDownRight,
  GripVertical,
  ListChecks,
  ListTree,
  Trash2,
} from "lucide-react";
import { type CSSProperties, useState } from "react";
import { useConfirm } from "../contexts/ConfirmContext";
import { useDayAnchor } from "../contexts/DayAnchorContext";
import { useSpellCheck } from "../contexts/SpellCheckContext";
import type { SubStat } from "../domain/selectors";
import {
  HORIZON_LABEL,
  HORIZON_PICK_ORDER,
  type Horizon,
  type Size,
  type Status,
  type TodoItem,
} from "../domain/types";
import { useEditMode } from "../hooks/useEditMode";
import { ageLabel, daysSince, formatDate } from "../lib/visuals";
import { DoneCheckbox } from "./DoneCheckbox";
import { DetailPreview, SubItemList, useHoverPopover } from "./HoverCard";
import { KebabMenu } from "./KebabMenu";
import { MatrixToggles } from "./MatrixToggle";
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
  item: TodoItem;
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
  onToggleUrgent: (id: string) => void;
  onToggleImportant: (id: string) => void;
  onDelete: (id: string) => void;
  onArchive?: (id: string) => void;
  // Quick-add an empty subitem from the overflow menu (SPEC#sub-todos). Offered only
  // for a top-level item, since sub-todos are single-level (a child can't nest).
  onAddSubitem?: (id: string) => void;
  // Promote a subtask to a top-level item (clears `parentId`). Offered in the
  // overflow menu only for an item that has a parent (SPEC#sub-todos).
  onPromote?: (id: string) => void;
  subStats?: SubStat;
  subItems?: TodoItem[];
  drag?: DragProps;
  // Show the item's own horizon as an inline pill — set on a nested child whose
  // horizon differs from its parent's, so a Today subtask stands out under a
  // Someday project (SPEC#sub-todos).
  showHorizonPill?: boolean;
  // Parent context for a cross-horizon child shown on its own horizon tab (or a
  // Kanban child card): a breadcrumb back to the project. `null`/absent = none.
  parentCrumb?: { id: string; title: string } | null;
  // Start the row in editing mode immediately (used for freshly created items
  // and the `Enter`/`e` keyboard rename). The row enters
  // edit mode both on mount and when this flips false→true on an already-mounted
  // row. When editing ends, `onInitialEditDone` is called so the parent can clear
  // its "this row is being edited" state.
  initialEditing?: boolean;
  onInitialEditDone?: () => void;
  // Keyboard cursor: `isCursor` draws the focus ring;
  // `onCursorTo` reports a click on this row so the cursor moves there.
  isCursor?: boolean;
  onCursorTo?: (id: string) => void;
  // Keyboard menu open signal: when it targets this row,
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
  onToggleUrgent,
  onToggleImportant,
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
  const spellCheck = useSpellCheck();
  const confirm = useConfirm();
  const done = item.status === "done";
  // `dropped` is the "decided not to do" terminal twin of done: its title is struck
  // through like a done item, but the quick-toggle checkbox is disabled (the status
  // is set/cleared only via the status pill, never the checkbox).
  const dropped = item.status === "dropped";
  const struck = done || dropped;
  // Per-control keyboard open signals: only the targeted menu on this row sees a
  // bumped counter; the rest stay at 0 (never open).
  const statusMenuSignal =
    menuSignal && menuSignal.id === item.id && menuSignal.kind === "status"
      ? menuSignal.n
      : 0;
  const horizonMenuSignal =
    menuSignal && menuSignal.id === item.id && menuSignal.kind === "horizon"
      ? menuSignal.n
      : 0;
  const dayAnchor = useDayAnchor();
  const waitingDays =
    item.status === "waiting"
      ? daysSince(item.waitingSince ?? item.updatedAt, dayAnchor ?? undefined)
      : 0;
  const hasDetail = item.description.trim() !== "";

  const [draft, setDraft] = useState(item.title);
  // Enter edit mode when `initialEditing` flips false→true on an already-mounted
  // row, or starts the freshly created row in edit mode (`editOnMount`) — the
  // `Enter`/`e` keyboard rename path.
  const { editing, setEditing } = useEditMode(
    initialEditing,
    () => setDraft(item.title),
    { editOnMount: true },
  );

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
      // The keyboard cursor follows a click on the row,
      // which reports it upward via `onCursorTo`. The id attribute lets App
      // scroll the cursored row into view after an arrow move.
      data-cursor-id={item.id}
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

      {/* checkbox: quick done toggle (disabled while dropped — status pill only) */}
      <DoneCheckbox
        done={done}
        dropped={dropped}
        onToggle={() => onToggleDone(item.id)}
      />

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
          className="flex max-w-40 shrink-0 items-center gap-0.5 truncate text-xs text-slate-400 hover:text-slate-600 hover:underline"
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
          spellCheck={spellCheck}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) commit();
            // Guard against IME: Escape during composition only cancels the
            // conversion, so it must not tear down a freshly created row.
            if (e.key === "Escape" && !e.nativeEvent.isComposing) {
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
            struck ? "line-through text-slate-400" : "text-slate-800",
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

      {/* meta: indicators → waiting → tags → size → horizon → age.
          shrink-0 so a long, truncated title only squeezes the title (it has
          min-w-0) — never this block; otherwise the meta div shrinks below its
          content and its non-shrinking children (the age) spill past its right
          edge, misaligning the age column across rows. */}
      <div className="flex shrink-0 items-center gap-2 text-xs text-slate-400">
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
        {item.due && (
          <span
            title={`Due ${item.due}`}
            className="flex shrink-0 items-center gap-1 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500"
          >
            <CalendarClock size={11} />
            {item.due}
          </span>
        )}
        <TagChips tags={item.tags} />
        {showHorizonPill && item.horizon !== "archived" && (
          <span className="shrink-0 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-slate-500">
            {HORIZON_LABEL[item.horizon]}
          </span>
        )}
        <SizePill size={item.size} onChange={(s) => onChangeSize(item.id, s)} />
        {/* urgency / importance — lit axes always show; unset ones reveal on
            row hover (the row is a `group`), reserving their width either way */}
        <MatrixToggles
          item={item}
          onToggleImportant={onToggleImportant}
          onToggleUrgent={onToggleUrgent}
          size={14}
          revealOnHover
        />
        {/* age doubles as a link to the full detail page */}
        <button
          type="button"
          onClick={() => onOpen(item.id)}
          title={formatDate(item.createdAt)}
          className="w-12 shrink-0 cursor-pointer whitespace-nowrap rounded text-right hover:text-slate-600 hover:underline"
        >
          {ageLabel(item.createdAt, dayAnchor ?? undefined)}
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
            options: HORIZON_PICK_ORDER.map((h) => ({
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
          // Add subitem is offered only for a top-level item (SPEC#sub-todos):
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
          // Promote is offered only for a subtask (SPEC#sub-todos): detaches it into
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
          // Archive is only offered for terminal items — done or dropped
          // (SPEC#status-and-horizon).
          ...(onArchive && struck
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
            onSelect: async () => {
              if (
                await confirm({
                  title: `Delete "${item.title}"?`,
                  tone: "danger",
                })
              )
                onDelete(item.id);
            },
          },
        ]}
      />
    </div>
  );
}

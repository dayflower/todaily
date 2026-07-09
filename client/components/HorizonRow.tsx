import type {
  DraggableAttributes,
  DraggableSyntheticListeners,
} from "@dnd-kit/core";
import {
  AlignLeft,
  Check,
  CornerDownRight,
  Flag,
  Hash,
  ListChecks,
  Zap,
} from "lucide-react";
import type { CSSProperties } from "react";
import { useDayAnchor } from "../contexts/DayAnchorContext";
import type { SubStat } from "../domain/selectors";
import type { Size, Status, TodoItem } from "../domain/types";
import { daysSince, formatDate } from "../lib/visuals";
import { DetailPreview, SubItemList, useHoverPopover } from "./HoverCard";
import { SizePill } from "./SizePill";
import { StarButton } from "./StarButton";
import { StatusPill } from "./StatusPill";
import { TagChips } from "./TagChips";
import { Tooltip } from "./Tooltip";

export interface RowDragProps {
  setNodeRef: (el: HTMLElement | null) => void;
  attributes: DraggableAttributes;
  listeners: DraggableSyntheticListeners;
  style: CSSProperties;
  isDragging: boolean;
}

interface Props {
  item: TodoItem;
  onOpen: (id: string) => void;
  onChangeStatus: (id: string, s: Status) => void;
  onChangeSize: (id: string, s: Size) => void;
  onToggleStar: (id: string) => void;
  onToggleUrgent: (id: string) => void;
  onToggleImportant: (id: string) => void;
  onToggleDone: (id: string) => void;
  subStats?: SubStat;
  subItems?: TodoItem[];
  drag?: RowDragProps;
  // Parent context for a subtask row — a breadcrumb back to its project, shown
  // when the horizon board includes subtasks (SPEC#sub-todos). `null`/absent = none.
  parentCrumb?: { id: string; title: string } | null;
}

// A compact list-style row for the horizon board. The whole row is the drag
// source (no grip) so it can be flung between columns; embedded controls
// (star / checkbox / pills) stop propagation, and a plain click opens detail.
// Sub-todos are intentionally not rendered here.
export function HorizonRow({
  item,
  onOpen,
  onChangeStatus,
  onChangeSize,
  onToggleStar,
  onToggleDone,
  subStats,
  subItems,
  drag,
  parentCrumb,
}: Props) {
  const done = item.status === "done";
  // `dropped` mirrors done's struck title but disables the quick-toggle checkbox
  // (the status is changed only via the status pill).
  const dropped = item.status === "dropped";
  const struck = done || dropped;
  const hasDetail = item.description.trim() !== "";

  // A single row-level popover aggregates the metadata trimmed from the row
  // (waiting age, matrix flags, tags, created date, sub-items, detail) so the
  // row itself stays scannable. Read-only — the row keeps its own interactive
  // controls, and the portal is pointer-events-none.
  const rowHover = useHoverPopover(
    <HorizonRowSummary item={item} subItems={subItems ?? []} />,
  );
  // Merge the drag ref with the hover trigger ref onto the row element.
  const setRowRef = (el: HTMLElement | null) => {
    drag?.setNodeRef(el);
    rowHover.triggerProps.ref(el);
  };

  return (
    <div
      ref={setRowRef}
      style={drag?.style}
      {...drag?.attributes}
      {...drag?.listeners}
      onClick={() => onOpen(item.id)}
      onMouseEnter={rowHover.triggerProps.onMouseEnter}
      onMouseLeave={rowHover.triggerProps.onMouseLeave}
      className={[
        "group flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2 py-1.5 shadow-sm hover:border-slate-300",
        drag ? "cursor-grab active:cursor-grabbing" : "",
        drag?.isDragging ? "opacity-50" : "",
      ].join(" ")}
    >
      <StarButton on={item.starred} onToggle={() => onToggleStar(item.id)} />

      {/* checkbox: quick done toggle (disabled while dropped — status pill only) */}
      <Tooltip
        label={dropped ? "Dropped" : done ? "Mark as not done" : "Mark as done"}
      >
        <button
          type="button"
          disabled={dropped}
          onClick={(e) => {
            e.stopPropagation();
            onToggleDone(item.id);
          }}
          className={[
            "size-5 shrink-0 rounded border-2 grid place-items-center",
            done
              ? "cursor-pointer bg-primary-500 border-primary-500 text-white"
              : dropped
                ? "cursor-not-allowed border-slate-200 bg-slate-50"
                : "cursor-pointer border-slate-300 hover:border-slate-400",
          ].join(" ")}
        >
          {done && <Check size={14} strokeWidth={3} />}
        </button>
      </Tooltip>

      <StatusPill
        status={item.status}
        onChange={(s) => onChangeStatus(item.id, s)}
        dotOnly
      />

      {parentCrumb && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpen(parentCrumb.id);
          }}
          title={`In ${parentCrumb.title}`}
          className="flex max-w-32 shrink-0 items-center gap-0.5 truncate text-[11px] text-slate-400 hover:text-slate-600 hover:underline"
        >
          <CornerDownRight size={11} className="shrink-0" />
          <span className="truncate">{parentCrumb.title}</span>
        </button>
      )}

      <span
        className={[
          "min-w-0 flex-1 truncate text-sm",
          struck ? "line-through text-slate-400" : "text-slate-800",
        ].join(" ")}
      >
        {item.title}
      </span>

      {/* meta: detail hint → sub-tasks → size → tags hint (rest is on hover) */}
      <div className="flex shrink-0 items-center gap-2 text-[11px] text-slate-400">
        {hasDetail && (
          <AlignLeft size={12} aria-label="has details" className="shrink-0" />
        )}
        {subStats && subStats.total > 0 && (
          <span
            className={[
              "flex shrink-0 items-center gap-0.5",
              subStats.done === subStats.total ? "text-emerald-600" : "",
            ].join(" ")}
          >
            <ListChecks size={12} />
            {subStats.done}/{subStats.total}
          </span>
        )}
        <SizePill size={item.size} onChange={(s) => onChangeSize(item.id, s)} />
        {item.tags.length > 0 && (
          <Hash size={12} aria-label="has tags" className="shrink-0" />
        )}
      </div>
      {rowHover.popover}
    </div>
  );
}

// Read-only summary shown in the row's hover popover. Surfaces the metadata
// trimmed from the row so the board stays scannable; each section renders only
// when it has content.
function HorizonRowSummary({
  item,
  subItems,
}: {
  item: TodoItem;
  subItems: TodoItem[];
}) {
  const dayAnchor = useDayAnchor();
  const waitingDays =
    item.status === "waiting"
      ? daysSince(item.waitingSince ?? item.updatedAt, dayAnchor ?? undefined)
      : 0;
  const hasDetail = item.description.trim() !== "";
  return (
    <div className="space-y-2">
      <div className="font-medium text-slate-800">{item.title}</div>
      <div className="flex flex-wrap items-center gap-1.5">
        <StatusPill status={item.status} readOnly />
        <SizePill size={item.size} readOnly />
        {item.important && (
          <span className="flex items-center gap-0.5 text-lime-600">
            <Flag size={12} fill="currentColor" />
            Important
          </span>
        )}
        {item.urgent && (
          <span className="flex items-center gap-0.5 text-amber-600">
            <Zap size={12} fill="currentColor" />
            Urgent
          </span>
        )}
        {item.status === "waiting" && (
          <span className="text-amber-600">Waiting {waitingDays}d</span>
        )}
      </div>
      {item.tags.length > 0 && <TagChips tags={item.tags} />}
      {subItems.length > 0 && <SubItemList items={subItems} />}
      {hasDetail && <DetailPreview text={item.description} />}
      <div className="text-slate-400">Created {formatDate(item.createdAt)}</div>
    </div>
  );
}

import type {
  DraggableAttributes,
  DraggableSyntheticListeners,
} from "@dnd-kit/core";
import {
  AlignLeft,
  Check,
  CornerDownRight,
  Hash,
  ListChecks,
} from "lucide-react";
import type { CSSProperties } from "react";
import { useDayAnchor } from "../contexts/DayAnchorContext";
import type { SubStat } from "../domain/selectors";
import type { Size, Status, TodoItem } from "../domain/types";
import { ageLabel, daysSince, formatDate } from "../lib/visuals";
import { DetailPreview, SubItemList, useHoverPopover } from "./HoverCard";
import { MatrixToggles } from "./MatrixToggle";
import { SizePill } from "./SizePill";
import { StarButton } from "./StarButton";
import { StatusPill } from "./StatusPill";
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
  onToggleUrgent,
  onToggleImportant,
  onToggleDone,
  subStats,
  subItems,
  drag,
  parentCrumb,
}: Props) {
  const dayAnchor = useDayAnchor();
  const done = item.status === "done";
  // `dropped` mirrors done's struck title but disables the quick-toggle checkbox
  // (the status is changed only via the status pill).
  const dropped = item.status === "dropped";
  const struck = done || dropped;
  const waitingDays =
    item.status === "waiting"
      ? daysSince(item.waitingSince ?? item.updatedAt, dayAnchor ?? undefined)
      : 0;
  const hasDetail = item.description.trim() !== "";

  const titleHover = useHoverPopover(item.title, { whenTruncated: true });
  const detailHover = useHoverPopover(
    <DetailPreview text={item.description} />,
  );
  const subHover = useHoverPopover(<SubItemList items={subItems ?? []} />);
  const tagsHover = useHoverPopover(
    <span className="flex flex-wrap gap-1">
      {item.tags.map((t) => (
        <span key={t} className="text-slate-600">
          #{t}
        </span>
      ))}
    </span>,
  );

  return (
    <div
      ref={drag?.setNodeRef}
      style={drag?.style}
      {...drag?.attributes}
      {...drag?.listeners}
      onClick={() => onOpen(item.id)}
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
          className="flex max-w-[8rem] shrink-0 items-center gap-0.5 truncate text-[11px] text-slate-400 hover:text-slate-600 hover:underline"
        >
          <CornerDownRight size={11} className="shrink-0" />
          <span className="truncate">{parentCrumb.title}</span>
        </button>
      )}

      <span
        {...titleHover.triggerProps}
        className={[
          "min-w-0 flex-1 truncate text-sm",
          struck ? "line-through text-slate-400" : "text-slate-800",
        ].join(" ")}
      >
        {item.title}
      </span>
      {titleHover.popover}

      {/* meta: indicators → waiting → tags (icon) → size → age */}
      <div className="flex shrink-0 items-center gap-2 text-[11px] text-slate-400">
        {hasDetail && (
          <span {...detailHover.triggerProps} className="shrink-0">
            <AlignLeft size={12} aria-label="has details" />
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
            <ListChecks size={12} />
            {subStats.done}/{subStats.total}
            {subHover.popover}
          </span>
        )}
        {item.status === "waiting" && (
          <span className="shrink-0 text-amber-600">{waitingDays}d</span>
        )}
        {item.tags.length > 0 && (
          <span {...tagsHover.triggerProps} className="shrink-0">
            <Hash size={12} aria-label="has tags" />
            {tagsHover.popover}
          </span>
        )}
        <SizePill size={item.size} onChange={(s) => onChangeSize(item.id, s)} />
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
          onClick={(e) => {
            e.stopPropagation();
            onOpen(item.id);
          }}
          title={formatDate(item.createdAt)}
          className="w-12 cursor-pointer rounded text-right hover:text-slate-600 hover:underline"
        >
          {ageLabel(item.createdAt, dayAnchor ?? undefined)}
        </button>
      </div>
    </div>
  );
}

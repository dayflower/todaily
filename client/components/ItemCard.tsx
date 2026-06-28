import type {
  DraggableAttributes,
  DraggableSyntheticListeners,
} from "@dnd-kit/core";
import {
  AlignLeft,
  CalendarClock,
  CornerDownRight,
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
import { TagChips } from "./TagChips";

export interface CardDragProps {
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
  subStats?: SubStat;
  subItems?: TodoItem[];
  drag?: CardDragProps;
  // Parent context for a subtask card — a breadcrumb back to its project, since
  // the Kanban is flat and the parent may live on another horizon (SPEC#sub-todos).
  parentCrumb?: { id: string; title: string } | null;
  // Keyboard cursor: `isCursor` draws the focus ring;
  // `onCursorTo` reports a click on this card so the cursor moves there.
  isCursor?: boolean;
  onCursorTo?: (id: string) => void;
}

export function ItemCard({
  item,
  onOpen,
  onChangeStatus,
  onChangeSize,
  onToggleStar,
  onToggleUrgent,
  onToggleImportant,
  subStats,
  subItems,
  drag,
  parentCrumb,
  isCursor,
  onCursorTo,
}: Props) {
  const dayAnchor = useDayAnchor();
  // Both terminal statuses (done / dropped) strike the title through.
  const struck = item.status === "done" || item.status === "dropped";
  const waitingDays =
    item.status === "waiting"
      ? daysSince(item.waitingSince ?? item.updatedAt, dayAnchor ?? undefined)
      : 0;
  const hasDetail = item.description.trim() !== "";

  const detailHover = useHoverPopover(
    <DetailPreview text={item.description} />,
  );
  const subHover = useHoverPopover(<SubItemList items={subItems ?? []} />);

  return (
    <div
      ref={drag?.setNodeRef}
      style={drag?.style}
      {...drag?.attributes}
      {...drag?.listeners}
      data-card-cursor-id={item.id}
      onClick={() => {
        onCursorTo?.(item.id);
        onOpen(item.id);
      }}
      className={[
        "group rounded-lg border bg-white px-3 py-2 shadow-sm",
        isCursor
          ? "border-primary-300 ring-1 ring-primary-300"
          : "border-slate-200 hover:border-slate-300",
        drag ? "cursor-grab active:cursor-grabbing" : "",
        drag?.isDragging ? "opacity-50" : "",
      ].join(" ")}
    >
      {parentCrumb && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpen(parentCrumb.id);
          }}
          title={`In ${parentCrumb.title}`}
          className="mb-1 flex max-w-full items-center gap-0.5 truncate text-[11px] text-slate-400 hover:text-slate-600 hover:underline"
        >
          <CornerDownRight size={11} className="shrink-0" />
          <span className="truncate">{parentCrumb.title}</span>
        </button>
      )}
      <div className="flex items-start gap-2">
        <StarButton on={item.starred} onToggle={() => onToggleStar(item.id)} />
        <span
          title="Open detail"
          className={[
            "flex-1 text-sm transition-colors duration-150",
            struck ? "line-through text-slate-400" : "text-slate-800",
          ].join(" ")}
        >
          {item.title}
        </span>
      </div>

      {/* line 1: status, waiting, size */}
      <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
        <StatusPill
          status={item.status}
          onChange={(s) => onChangeStatus(item.id, s)}
        />
        {item.status === "waiting" && (
          <span className="text-amber-600">{waitingDays}d waiting</span>
        )}
        <SizePill size={item.size} onChange={(s) => onChangeSize(item.id, s)} />
        <MatrixToggles
          item={item}
          onToggleImportant={onToggleImportant}
          onToggleUrgent={onToggleUrgent}
          size={14}
          revealOnHover
        />
      </div>

      {/* line 2: indicators + tags + age */}
      <div className="mt-1.5 flex items-center gap-2 text-[11px] text-slate-400">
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
        {item.due && (
          <span
            title={`Due ${item.due}`}
            className="flex shrink-0 items-center gap-1 rounded-full bg-slate-100 px-1.5 py-0.5 font-medium text-slate-500"
          >
            <CalendarClock size={11} />
            {item.due}
          </span>
        )}
        <TagChips tags={item.tags} />
        {/* age doubles as a link to the full detail page */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpen(item.id);
          }}
          title={formatDate(item.createdAt)}
          className="ml-auto cursor-pointer rounded hover:text-slate-600 hover:underline"
        >
          {ageLabel(item.createdAt, dayAnchor ?? undefined)}
        </button>
      </div>
    </div>
  );
}

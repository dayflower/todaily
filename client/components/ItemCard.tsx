import type {
  DraggableAttributes,
  DraggableSyntheticListeners,
} from "@dnd-kit/core";
import { AlignLeft, ListChecks } from "lucide-react";
import type { CSSProperties } from "react";
import type { SubStat } from "../mock/selectors";
import type { Horizon, Item, Size, Status } from "../mock/types";
import { ageLabel, daysSince } from "../mock/visuals";
import { HorizonPill } from "./HorizonPill";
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
  item: Item;
  onOpen: (id: string) => void;
  onChangeStatus: (id: string, s: Status) => void;
  onChangeHorizon: (id: string, h: Horizon) => void;
  onChangeSize: (id: string, s: Size) => void;
  onToggleStar: (id: string) => void;
  subStats?: SubStat;
  drag?: CardDragProps;
}

export function ItemCard({
  item,
  onOpen,
  onChangeStatus,
  onChangeHorizon,
  onChangeSize,
  onToggleStar,
  subStats,
  drag,
}: Props) {
  const done = item.status === "done";
  const waitingDays = item.status === "waiting" ? daysSince(item.updatedAt) : 0;
  const hasDetail = item.detail.trim() !== "";

  return (
    <div
      ref={drag?.setNodeRef}
      style={drag?.style}
      {...drag?.attributes}
      {...drag?.listeners}
      onClick={() => onOpen(item.id)}
      className={[
        "rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-sm hover:border-slate-300",
        drag ? "cursor-grab active:cursor-grabbing" : "",
        drag?.isDragging ? "opacity-50" : "",
      ].join(" ")}
    >
      <div className="flex items-start gap-2">
        <StarButton on={item.starred} onToggle={() => onToggleStar(item.id)} />
        <span
          className={[
            "flex-1 text-sm",
            done ? "line-through text-slate-400" : "text-slate-800",
          ].join(" ")}
        >
          {item.title}
        </span>
      </div>

      {/* line 1: status, waiting, size, horizon */}
      <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
        <StatusPill
          status={item.status}
          onChange={(s) => onChangeStatus(item.id, s)}
        />
        {item.status === "waiting" && (
          <span className="text-amber-600">{waitingDays}d waiting</span>
        )}
        <SizePill size={item.size} onChange={(s) => onChangeSize(item.id, s)} />
        <HorizonPill
          horizon={item.horizon}
          onChange={(h) => onChangeHorizon(item.id, h)}
        />
      </div>

      {/* line 2: indicators + tags + age */}
      <div className="mt-1.5 flex items-center gap-2 text-[11px] text-slate-400">
        {hasDetail && (
          <AlignLeft size={12} className="shrink-0" aria-label="has details" />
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
        <TagChips tags={item.tags} />
        <span className="ml-auto">{ageLabel(item.updatedAt)}</span>
      </div>
    </div>
  );
}

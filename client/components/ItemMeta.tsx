import { AlignLeft, CornerDownRight, ListChecks } from "lucide-react";
import type { SubStat } from "../domain/selectors";
import type { TodoItem } from "../domain/types";
import { DetailPreview, SubItemList, useHoverPopover } from "./HoverCard";

// Parent breadcrumb shown on a cross-horizon child so it keeps its project
// context (SPEC#sub-todos). Clicking navigates to the parent and never opens the
// child — the same behavior across the List / Kanban / Horizon views. `className`
// carries the per-view layout (inline vs its own line, width clamp).
export function ParentCrumb({
  crumb,
  onOpen,
  className = "",
}: {
  crumb: { id: string; title: string };
  onOpen: (id: string) => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={(e) => {
        // Navigate to the parent, not this row's own detail.
        e.stopPropagation();
        onOpen(crumb.id);
      }}
      title={`In ${crumb.title}`}
      className={[
        "flex items-center gap-0.5 truncate hover:text-slate-600 hover:underline",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <CornerDownRight size={12} className="shrink-0" />
      <span className="truncate">{crumb.title}</span>
    </button>
  );
}

// The two row-meta indicators shared by every item view: a "has details" glyph
// and a done/total sub-task counter (SPEC#sub-todos). `withHovers` mounts the
// per-indicator hover popovers (List / Kanban); the dense Horizon board omits
// them in favor of a single whole-row popover, so it passes false (the default).
export function ItemIndicators({
  item,
  subStats,
  subItems,
  withHovers = false,
}: {
  item: TodoItem;
  subStats?: SubStat;
  subItems?: TodoItem[];
  withHovers?: boolean;
}) {
  const hasDetail = item.description.trim() !== "";
  const detailHover = useHoverPopover(
    <DetailPreview text={item.description} />,
  );
  const subHover = useHoverPopover(<SubItemList items={subItems ?? []} />);
  return (
    <>
      {hasDetail &&
        (withHovers ? (
          <span {...detailHover.triggerProps} className="shrink-0">
            <AlignLeft size={12} aria-label="has details" />
            {detailHover.popover}
          </span>
        ) : (
          <AlignLeft size={12} aria-label="has details" className="shrink-0" />
        ))}
      {subStats && subStats.total > 0 && (
        <span
          {...(withHovers ? subHover.triggerProps : {})}
          className={[
            "flex shrink-0 items-center gap-0.5",
            subStats.done === subStats.total ? "text-emerald-600" : "",
          ]
            .filter(Boolean)
            .join(" ")}
        >
          <ListChecks size={12} />
          {subStats.done}/{subStats.total}
          {withHovers && subHover.popover}
        </span>
      )}
    </>
  );
}

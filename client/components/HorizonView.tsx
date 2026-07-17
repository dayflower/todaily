import type { SubStat } from "../domain/selectors";
import {
  type ActiveHorizon,
  HORIZON_LABEL,
  HORIZON_ORDER,
  type Horizon,
  type Size,
  type Status,
  type TodoItem,
} from "../domain/types";
import { HORIZON_STYLE } from "../lib/visuals";
import { DragDropGrid } from "./DragDropGrid";
import { HorizonRow } from "./HorizonRow";

interface Handlers {
  onOpen: (id: string) => void;
  onChangeStatus: (id: string, s: Status) => void;
  onChangeSize: (id: string, s: Size | null) => void;
  onToggleStar: (id: string) => void;
  onToggleUrgent: (id: string) => void;
  onToggleImportant: (id: string) => void;
  onToggleDone: (id: string) => void;
}

interface Props extends Handlers {
  items: TodoItem[];
  // childId → parent item, for a subtask row's breadcrumb (only relevant when
  // the board includes subtasks; the parent may sit in another column).
  parentById: Map<string, TodoItem>;
  subStats: Map<string, SubStat>;
  subItems: Map<string, TodoItem[]>;
  // Move a row to `toHorizon`, positioned before `beforeId` (or after `afterId`
  // when it's last in the column). One minimal move.
  onMoveHorizon: (
    id: string,
    toHorizon: Horizon,
    beforeId: string | null,
    afterId: string | null,
  ) => void;
}

// The horizon board (Today / Week / Someday). A thin wrapper over the shared
// <DragDropGrid> keyed by Horizon, rendering each item as a <HorizonRow>.
// Archived items never appear on the board (columnOf returns null for them).
export function HorizonView({
  items,
  parentById,
  subStats,
  subItems,
  onMoveHorizon,
  ...handlers
}: Props) {
  return (
    <DragDropGrid<ActiveHorizon>
      items={items}
      columnKeys={HORIZON_ORDER}
      // Archived and Cold have no column on the all-horizons board — each is
      // reached by its own view (SPEC#layout). `columnKeys` already omits them,
      // so this is belt-and-suspenders but keeps the intent explicit.
      columnOf={(it) =>
        it.horizon === "archived" || it.horizon === "cold" ? null : it.horizon
      }
      labelOf={(h) => HORIZON_LABEL[h]}
      columnClassOf={(h) => HORIZON_STYLE[h].column}
      onMoveItem={onMoveHorizon}
      outerClassName="h-full px-4 py-4"
      rowClassName="flex h-full gap-4"
      columnClassName="flex min-w-0 flex-1 flex-col"
      columnBodyClassName="flex-1 space-y-1.5 overflow-y-auto rounded-b p-2 transition-colors"
      renderItem={(item, drag) => {
        const parent = parentById.get(item.id);
        return (
          <HorizonRow
            item={item}
            subStats={subStats.get(item.id)}
            subItems={subItems.get(item.id)}
            parentCrumb={parent ? { id: parent.id, title: parent.title } : null}
            drag={drag}
            {...handlers}
          />
        );
      }}
      renderOverlay={(item) => (
        <HorizonRow
          item={item}
          subStats={subStats.get(item.id)}
          subItems={subItems.get(item.id)}
          onOpen={() => {}}
          onChangeStatus={() => {}}
          onChangeSize={() => {}}
          onToggleStar={() => {}}
          onToggleUrgent={() => {}}
          onToggleImportant={() => {}}
          onToggleDone={() => {}}
        />
      )}
    />
  );
}

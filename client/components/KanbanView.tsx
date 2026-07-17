import type { SubStat } from "../domain/selectors";
import {
  type Size,
  STATUS_LABEL,
  STATUS_ORDER,
  type Status,
  type TodoItem,
} from "../domain/types";
import { STATUS_STYLE } from "../lib/visuals";
import { DragDropGrid } from "./DragDropGrid";
import { ItemCard } from "./ItemCard";

interface Handlers {
  onOpen: (id: string) => void;
  onChangeStatus: (id: string, s: Status) => void;
  onChangeSize: (id: string, s: Size | null) => void;
  onToggleStar: (id: string) => void;
  onToggleUrgent: (id: string) => void;
  onToggleImportant: (id: string) => void;
}

interface Props extends Handlers {
  items: TodoItem[];
  // childId → parent item, for a subtask card's breadcrumb (the parent may live
  // on another horizon, so it isn't in this board's item set).
  parentById: Map<string, TodoItem>;
  subStats: Map<string, SubStat>;
  subItems: Map<string, TodoItem[]>;
  // Move a card to `toStatus`, positioned before `beforeId` (or after
  // `afterId` when it's last in the column). One minimal move.
  onMoveCard: (
    id: string,
    toStatus: Status,
    beforeId: string | null,
    afterId: string | null,
  ) => void;
  // Keyboard cursor: the cursored card id + a callback to
  // move the cursor when a pointer lands on a card.
  cursorId?: string | null;
  onCursorTo?: (id: string) => void;
}

// The status board (Inbox → … → Done). A thin wrapper over the shared
// <DragDropGrid> keyed by Status, rendering each item as an <ItemCard>.
export function KanbanView({
  items,
  parentById,
  subStats,
  subItems,
  onMoveCard,
  cursorId,
  onCursorTo,
  ...handlers
}: Props) {
  return (
    <DragDropGrid<Status>
      items={items}
      columnKeys={STATUS_ORDER}
      columnOf={(it) => it.status}
      labelOf={(s) => STATUS_LABEL[s]}
      columnClassOf={(s) => STATUS_STYLE[s].column}
      onMoveItem={onMoveCard}
      outerClassName="h-full overflow-x-auto px-4 py-4"
      rowClassName="flex gap-4 min-w-max h-full"
      columnClassName="w-72 flex flex-col"
      columnBodyClassName="flex-1 space-y-2 rounded-b p-2 transition-colors"
      renderItem={(item, drag) => {
        const parent = parentById.get(item.id);
        return (
          <ItemCard
            item={item}
            subStats={subStats.get(item.id)}
            subItems={subItems.get(item.id)}
            parentCrumb={parent ? { id: parent.id, title: parent.title } : null}
            isCursor={item.id === cursorId}
            onCursorTo={onCursorTo}
            drag={drag}
            {...handlers}
          />
        );
      }}
      renderOverlay={(item) => (
        <ItemCard
          item={item}
          subStats={subStats.get(item.id)}
          subItems={subItems.get(item.id)}
          onOpen={() => {}}
          onChangeStatus={() => {}}
          onChangeSize={() => {}}
          onToggleStar={() => {}}
          onToggleUrgent={() => {}}
          onToggleImportant={() => {}}
        />
      )}
    />
  );
}

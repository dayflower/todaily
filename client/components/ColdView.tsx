import type { TodoItem } from "../domain/types";
import { RestoreOnlyList } from "./RestoreOnlyList";

interface Props {
  items: TodoItem[]; // active items with horizon === "cold", newest-updated first
  onOpen: (id: string) => void;
  onRestore: (id: string) => void;
}

// The Cold view (SPEC#status-and-horizon) — a restore-only list of cold items.
// Unlike ArchivedView this reads live `items` (cold items are not evicted), so
// it shows `updatedAt` age. See RestoreOnlyList for the shared presentation.
export function ColdView({ items, onOpen, onRestore }: Props) {
  return (
    <RestoreOnlyList
      rows={items.map((it) => ({
        id: it.id,
        title: it.title,
        at: it.updatedAt,
      }))}
      emptyLabel="No cold items"
      onOpen={onOpen}
      onRestore={onRestore}
    />
  );
}

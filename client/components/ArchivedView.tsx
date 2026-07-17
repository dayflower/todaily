import type { ArchivedRef } from "../store/types";
import { RestoreOnlyList } from "./RestoreOnlyList";

interface Props {
  refs: ArchivedRef[]; // already ordered newest-archived first
  onOpen: (id: string) => void;
  onRestore: (id: string) => void;
}

// Read-only list of archived items, sourced from the `archived.md` index.
// Archived items no longer live in `items`, so only the index's minimal info is
// shown — `archivedAt` + `title` + a link to the (read-only) detail. Frozen
// status / size / tags are intentionally NOT listed (memo §3 decision 1); open
// the item to see them. See RestoreOnlyList for the shared presentation.
export function ArchivedView({ refs, onOpen, onRestore }: Props) {
  return (
    <RestoreOnlyList
      rows={refs.map((ref) => ({
        id: ref.id,
        title: ref.title,
        at: ref.archivedAt,
      }))}
      emptyLabel="No archived items"
      onOpen={onOpen}
      onRestore={onRestore}
    />
  );
}

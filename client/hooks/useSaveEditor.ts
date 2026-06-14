import { useCallback } from "react";
import { decideCommit } from "../domain/editorCommit";

export interface SaveEditorOptions {
  /** The current persisted body, to diff the draft against. */
  original: string;
  /** Persist a changed, non-empty body. */
  onSave: (body: string) => void;
  /** Delete the entry when the draft trims to empty (Slack-style). */
  onDelete: () => void;
  /** Always run after the decision — closes the editor (commit or no-op alike). */
  onFinish: () => void;
}

export interface SaveEditor {
  /** Commit `draft`: delete if empty, save if changed, else no-op — then finish. */
  save: (draft: string) => void;
}

// The shared "commit an inline edit" wrapper for the Slack-style note / comment
// bubbles and their replies. Routes the pure `decideCommit` outcome to the
// caller's delete/save callbacks (which close over any entry id) and always
// finishes by closing the editor.
export function useSaveEditor({
  original,
  onSave,
  onDelete,
  onFinish,
}: SaveEditorOptions): SaveEditor {
  const save = useCallback(
    (draft: string) => {
      const action = decideCommit(draft, original);
      if (action.kind === "delete") onDelete();
      else if (action.kind === "save") onSave(action.body);
      onFinish();
    },
    [original, onSave, onDelete, onFinish],
  );

  return { save };
}

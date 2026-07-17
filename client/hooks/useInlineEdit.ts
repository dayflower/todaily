import type { ChangeEvent, KeyboardEvent } from "react";
import { useState } from "react";
import { useEditMode } from "./useEditMode";

interface Options {
  /** The authoritative value; entering edit mode reseeds the draft from it. */
  value: string;
  /** Commit a trimmed draft that actually changed (Enter / blur). */
  onCommit: (next: string) => void;
  /** Escape pressed — runs before the editor closes. */
  onCancel?: () => void;
  /** The draft trimmed to nothing on commit. Default: treated as "no change"
   * (close without a write); ItemRow deletes an abandoned quick-add row, the
   * due field clears the date. */
  onEmpty?: () => void;
  /** Runs after every close (commit, empty or cancel) — e.g. ItemRow's
   * initial-edit handshake back to App. */
  onClose?: () => void;
  /** Keyboard edit trigger: a false→true flip enters edit mode without a
   * pointer (useEditMode passthrough — the `e`/`Enter` rename path). */
  active?: boolean;
  /** Start editing when `active` is already true at mount (a freshly created
   * row opens its editor immediately). */
  editOnMount?: boolean;
}

// Click-to-rename inline editing shared by ItemRow, DailyTaskPane rows, the
// wiki page title and the detail page's title + due chip: one draft seeded on
// entry, committed on Enter/blur (trimmed, only when changed), dismissed on
// Escape — with the `!isComposing` IME guard in exactly one place, so Enter /
// Escape during a CJK conversion only end the composition and never commit or
// tear down the editor.
export function useInlineEdit({
  value,
  onCommit,
  onCancel,
  onEmpty,
  onClose,
  active,
  editOnMount,
}: Options) {
  const [draft, setDraft] = useState(value);
  const { editing, setEditing } = useEditMode(active, () => setDraft(value), {
    editOnMount,
  });

  const start = () => {
    setDraft(value);
    setEditing(true);
  };
  const close = () => {
    setEditing(false);
    onClose?.();
  };
  const commit = () => {
    const t = draft.trim();
    if (!t) {
      onEmpty?.();
      close();
      return;
    }
    if (t !== value) onCommit(t);
    close();
  };
  const cancel = () => {
    onCancel?.();
    close();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // Guard against IME: Enter/Escape during composition only end the
    // conversion, so they must not commit or tear down the editor.
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter") commit();
    if (e.key === "Escape") cancel();
  };

  // Spread onto the edit <input>; callers add autoFocus / spellCheck / classes.
  const inputProps = {
    value: draft,
    onChange: (e: ChangeEvent<HTMLInputElement>) => setDraft(e.target.value),
    onBlur: commit,
    onKeyDown,
  };

  return { editing, setEditing, draft, setDraft, start, commit, inputProps };
}

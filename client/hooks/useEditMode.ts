import { useEffect, useRef, useState } from "react";

export interface EditMode {
  editing: boolean;
  setEditing: (v: boolean) => void;
}

// The shared "keyboard rename / edit trigger" guard used by ItemRow, the note /
// comment bubbles and their replies. A parent flips `active` (the `e`/`Enter`
// edit-target prop) false→true to open this line's editor without a pointer.
//
// The ref guards against re-entering when an unrelated prop change (e.g. a
// reconciled body/title) re-runs the effect — only a genuine false→true flip
// fires `onEnter` (where the caller seeds its draft from the latest body) and
// switches to edit mode.
//
// `editOnMount` (ItemRow) starts in edit mode when `active` is already true at
// mount — a freshly created row opens its editor immediately. The default (the
// bubbles) starts closed: a line mounted with `active` already true does not
// open, since the keyboard target is set after mount.
export function useEditMode(
  active: boolean | undefined,
  onEnter: () => void,
  options: { editOnMount?: boolean } = {},
): EditMode {
  const [editing, setEditing] = useState(
    (options.editOnMount ?? false) && (active ?? false),
  );
  const wasActive = useRef(active ?? false);
  // `onEnter` is intentionally excluded: it's a fresh closure each render, so the
  // effect (which only acts on the ref-guarded false→true transition) always sees
  // the latest body/title when it fires. Listing it would re-run every render to
  // no effect.
  // biome-ignore lint/correctness/useExhaustiveDependencies: ref-guarded; onEnter is captured fresh per render
  useEffect(() => {
    if (active && !wasActive.current) {
      onEnter();
      setEditing(true);
    }
    wasActive.current = active ?? false;
  }, [active]);

  return { editing, setEditing };
}

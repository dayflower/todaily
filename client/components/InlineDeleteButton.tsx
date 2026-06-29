import { Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Tooltip } from "./Tooltip";

// An in-place delete confirm for dense activity-log lines (SystemLine, ThreadLine):
// the resting trash icon, clicked, *arms* into a red "Delete?" button right where
// it sits, and a second click deletes. It replaces the centered ConfirmDialog for
// these per-line actions, whose generic "Delete this entry?" couldn't say *which*
// line it meant — arming in place keeps the target unambiguous (the user's idea).
// An outside pointer-down or Escape disarms without deleting, matching the modal's
// backdrop-click / Escape cancel.
//
// The keyboard delete shortcut arms the same control: useKeyboardNavigation finds
// the cursor line's resting button by its `data-inline-delete` marker and clicks
// it, so the gesture is Delete (arm) → Enter (confirm) / Escape (cancel). The
// armed button auto-focuses, so its own Enter handler confirms; Escape is caught
// by the captured document listener below before App's global back handler runs.
interface InlineDeleteButtonProps {
  /** Noun for the resting tooltip label: "entry", "note", "comment", "reply". */
  subject: string;
  /** Perform the deletion — called when the armed "Delete?" button is clicked. */
  onConfirm: () => void;
  /** Trash icon size in px (matches each host's other action icons). */
  size?: number;
  /** Notifies the host as the armed state flips, so it can keep its action bar
   *  visible and hide sibling actions while armed. */
  onArmedChange?: (armed: boolean) => void;
}

export function InlineDeleteButton({
  subject,
  onConfirm,
  size = 12,
  onArmedChange,
}: InlineDeleteButtonProps) {
  const [armed, setArmed] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const arm = (next: boolean) => {
    setArmed(next);
    onArmedChange?.(next);
  };

  // While armed, a pointer-down outside this control or an Escape disarms it
  // without deleting (mirrors ConfirmDialog's backdrop / Escape cancel). Captured
  // so Escape is consumed before App's global back handler navigates the pane.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only the armed flip should (re)bind the listeners; `arm` is recreated per render but stable in behavior.
  useEffect(() => {
    if (!armed) return;
    const onPointerDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) arm(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        arm(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [armed]);

  // `display: contents` so this wrapper adds no box to the host's flex action bar
  // (the DOM node still exists for the outside-click `contains` check).
  if (armed) {
    return (
      <div ref={ref} className="contents">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onConfirm();
          }}
          onKeyDown={(e) => {
            // Confirm on Enter here (not via the native click) and stop it before
            // App's global key handler can act on a bare Enter. Escape is left to
            // the captured document listener above, which disarms.
            if (e.key === "Enter") {
              e.preventDefault();
              e.stopPropagation();
              onConfirm();
            }
          }}
          // biome-ignore lint/a11y/noAutofocus: the armed confirm is focused so Enter confirms and Escape cancels, matching the modal it replaces.
          autoFocus
          className="flex cursor-pointer items-center gap-1 rounded bg-red-600 px-1.5 py-0.5 text-xs font-medium text-white hover:bg-red-700"
        >
          <Trash2 size={size} />
          Delete?
        </button>
      </div>
    );
  }

  return (
    <div ref={ref} className="contents">
      <Tooltip label={`Delete ${subject}`}>
        <button
          type="button"
          // The keyboard delete shortcut finds and clicks this button by its
          // marker to arm the cursor line (see useKeyboardNavigation).
          data-inline-delete
          onClick={(e) => {
            // Don't let the click bubble to the row's cursor-move handler.
            e.stopPropagation();
            arm(true);
          }}
          className="cursor-pointer rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-red-600"
        >
          <Trash2 size={size} />
        </button>
      </Tooltip>
    </div>
  );
}

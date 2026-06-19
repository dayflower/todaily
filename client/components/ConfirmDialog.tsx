import { useRef } from "react";
import type { ConfirmOptions } from "../contexts/ConfirmContext";
import { useFocusTrap } from "../lib/useFocusTrap";

interface Props {
  request: ConfirmOptions;
  onConfirm: () => void;
  onCancel: () => void;
}

// The in-app replacement for `window.confirm` — a centered modal styled to match
// the app's other overlays (ShortcutHelp / SettingsScreen) instead of the OS
// dialog. Dismissed by Escape, a backdrop click, or the Cancel button; the
// confirm button is auto-focused so Enter confirms (matching the native dialog's
// default). Tab is trapped within and focus returns to the opener on close.
// Driven by ConfirmProvider, which owns the request/resolve state.
export function ConfirmDialog({ request, onConfirm, onCancel }: Props) {
  const {
    title,
    body,
    confirmLabel = "OK",
    cancelLabel = "Cancel",
    tone = "default",
  } = request;
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef);

  return (
    <div
      className="animate-fade-in fixed inset-0 z-[60] grid place-items-center bg-slate-900/30 p-6"
      onClick={onCancel}
      onKeyDown={(e) => {
        // Cancel on Escape and stop it here so App's global back handler (which
        // would otherwise navigate / blur the pane behind the modal) never sees
        // it. Enter is left to the auto-focused confirm button's native handling.
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          onCancel();
        }
      }}
      role="presentation"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="animate-pop-in w-full max-w-sm rounded-xl border border-slate-200 bg-white p-5 shadow-xl focus:outline-none"
        onClick={(e) => e.stopPropagation()}
        role="alertdialog"
        aria-modal="true"
        aria-label={title}
      >
        <h2 className="text-base font-semibold text-slate-800">{title}</h2>
        {body && (
          <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-slate-600">
            {body}
          </p>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="cursor-pointer rounded-lg px-3 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-100"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            // biome-ignore lint/a11y/noAutofocus: a modal confirm — Enter should confirm by default, matching the native window.confirm it replaces.
            autoFocus
            className={[
              "cursor-pointer rounded-lg px-3 py-1.5 text-sm font-medium text-white",
              tone === "danger"
                ? "bg-red-600 hover:bg-red-700"
                : "bg-slate-800 hover:bg-slate-700",
            ].join(" ")}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

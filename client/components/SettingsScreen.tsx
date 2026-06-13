import { FolderOpen, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { useFocusTrap } from "../lib/useFocusTrap";
import type { AppSettings } from "../store/types";
import { Tooltip } from "./Tooltip";

interface Props {
  /** The loaded settings, or null while loading. */
  settings: AppSettings | null;
  loading: boolean;
  onClose: () => void;
  /** Pop the OS folder picker and persist the chosen vault root. */
  onChangeVault: () => void;
  /** Persist a renderer-owned settings patch (applies immediately). */
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
}

// Full-screen settings (PLAN-FILE-STORAGE Phase 5.1). Replaces the old
// gear-opens-the-folder-picker shortcut with a real screen. It reads as an
// overlay that opened rather than a navigated page: dismissed by the top-right
// close button or Escape (not a breadcrumb). The only setting so far is the
// vault root; changing it does not move existing files and takes effect on the
// next launch (documented first-cut limitation — surfaced inline below).
export function SettingsScreen({
  settings,
  loading,
  onClose,
  onChangeVault,
  onUpdateSettings,
}: Props) {
  const vaultRoot = settings?.vaultRoot ?? null;
  const enterToSend = settings?.enterToSend ?? true;
  const hintBar = settings?.hintBar ?? true;

  // Trap Tab within the screen and restore focus to the opener on close
  // (PLAN-KEYBOARD §5.4); it reads as a modal that took over the column.
  const rootRef = useRef<HTMLDivElement>(null);
  useFocusTrap(rootRef);

  // Close on Escape — the screen behaves like a modal that took over.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      className="flex h-full min-h-0 flex-col bg-white focus:outline-none"
    >
      <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
        <h1 className="text-xl font-semibold text-slate-800">Settings</h1>
        <Tooltip label="Close (Esc)">
          <button
            type="button"
            onClick={onClose}
            className="grid size-9 cursor-pointer place-items-center rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <X size={20} />
          </button>
        </Tooltip>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-2xl px-6 py-6">
          {loading ? (
            <div className="text-sm text-slate-400">Loading…</div>
          ) : (
            <div className="space-y-8">
              <section className="space-y-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-700">
                    Vault folder
                  </h2>
                  <p className="mt-1 text-sm text-slate-500">
                    The root directory for the Markdown file tree (tasks, daily
                    logs, and wiki pages).
                  </p>
                </div>

                <div className="flex items-center gap-3">
                  <div className="min-w-0 flex-1 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
                    {vaultRoot ? (
                      <span className="block truncate font-mono text-slate-700">
                        {vaultRoot}
                      </span>
                    ) : (
                      <span className="text-slate-400">
                        Not set (using default)
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={onChangeVault}
                    className="flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <FolderOpen size={16} /> Change…
                  </button>
                </div>

                <p className="text-xs text-slate-400">
                  Changing the folder does not move existing files and takes
                  effect after a restart.
                </p>
              </section>

              <section className="space-y-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-700">
                    Composer keys
                  </h2>
                  <p className="mt-1 text-sm text-slate-500">
                    How Enter and Shift+Enter behave in the activity-log
                    composer.
                  </p>
                </div>

                <div className="space-y-2">
                  {[
                    {
                      value: true,
                      title: "Enter sends, Shift+Enter inserts a newline",
                    },
                    {
                      value: false,
                      title: "Enter inserts a newline, Shift+Enter sends",
                    },
                  ].map((opt) => (
                    <label
                      key={String(opt.value)}
                      className="flex cursor-pointer items-center gap-2.5 rounded-md border border-slate-200 px-3 py-2 text-sm has-[:checked]:border-primary-400 has-[:checked]:bg-primary-50"
                    >
                      <input
                        type="radio"
                        name="enterToSend"
                        checked={enterToSend === opt.value}
                        onChange={() =>
                          onUpdateSettings({ enterToSend: opt.value })
                        }
                        className="size-4 cursor-pointer accent-primary-600"
                      />
                      <span className="text-slate-700">{opt.title}</span>
                    </label>
                  ))}
                </div>

                <p className="text-xs text-slate-400">
                  With “Enter sends”, the composer shows a per-message toggle to
                  temporarily insert newlines with Enter.
                </p>
              </section>

              <section className="space-y-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-700">
                    Keyboard hint bar
                  </h2>
                  <p className="mt-1 text-sm text-slate-500">
                    A one-line footer showing the keys you can press in the
                    focused pane. Full list is always under{" "}
                    <kbd className="rounded border border-slate-200 bg-slate-50 px-1 py-0.5 font-mono text-xs text-slate-500">
                      ?
                    </kbd>
                    .
                  </p>
                </div>

                <label className="flex cursor-pointer items-center gap-2.5 rounded-md border border-slate-200 px-3 py-2 text-sm has-[:checked]:border-primary-400 has-[:checked]:bg-primary-50">
                  <input
                    type="checkbox"
                    checked={hintBar}
                    onChange={(e) =>
                      onUpdateSettings({ hintBar: e.target.checked })
                    }
                    className="size-4 cursor-pointer accent-primary-600"
                  />
                  <span className="text-slate-700">
                    Show the keyboard hint bar at the bottom
                  </span>
                </label>
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

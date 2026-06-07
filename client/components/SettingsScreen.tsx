import { FolderOpen, X } from "lucide-react";
import { useEffect } from "react";
import type { AppSettings } from "../store/types";

interface Props {
  /** The loaded settings, or null while loading. */
  settings: AppSettings | null;
  loading: boolean;
  onClose: () => void;
  /** Pop the OS folder picker and persist the chosen vault root. */
  onChangeVault: () => void;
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
}: Props) {
  const vaultRoot = settings?.vaultRoot ?? null;

  // Close on Escape — the screen behaves like a modal that took over.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
        <h1 className="text-xl font-semibold text-slate-800">Settings</h1>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          title="Close (Esc)"
          className="grid size-9 cursor-pointer place-items-center rounded-lg text-slate-500 hover:bg-slate-100"
        >
          <X size={20} />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-2xl px-6 py-6">
          {loading ? (
            <div className="text-sm text-slate-400">Loading…</div>
          ) : (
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
          )}
        </div>
      </div>
    </div>
  );
}

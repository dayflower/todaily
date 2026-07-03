import { AlertTriangle, FolderOpen, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useConfirm } from "../contexts/ConfirmContext";
import {
  COMPOSER_KEYS,
  composerKeyLabel,
  orderComposerKeys,
  resolveComposerKeys,
  resolveReplyKeys,
} from "../lib/composerKeys";
import { isMacPlatform } from "../lib/shortcuts";
import {
  resolveSplit,
  SPLIT_GRANULARITIES,
  type SplitGranularity,
} from "../lib/splitGranularity";
import { resolveTheme, THEMES } from "../lib/themes";
import { useFocusTrap } from "../lib/useFocusTrap";
import type { AppSettings, ComposerKey } from "../store/types";
import { Tooltip } from "./Tooltip";

interface Props {
  /** The loaded settings, or null while loading. */
  settings: AppSettings | null;
  loading: boolean;
  // Whether the store is backed by a real filesystem (the Electron `ipc` store
  // and the Node-server `http` store). The Vault / Commands folder sections are
  // hidden when false (the web / test builds), where picking a folder is a no-op.
  hasFileSystem: boolean;
  // Whether those folders can be changed from the UI (an OS folder picker, the
  // `ipc` store only). When false but hasFileSystem is true (the `http` store),
  // the paths are shown read-only — they are fixed by environment variables.
  pathsEditable: boolean;
  onClose: () => void;
  /** Pop the OS folder picker and persist the chosen vault root. */
  onChangeVault: () => void;
  /** Pop the OS folder picker and persist the chosen slash-commands directory. */
  onChangeCommandsDir: () => void;
  /** Persist a renderer-owned settings patch (applies immediately). */
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
}

// A labeled set of toggle chips over the five Enter-family keys (SPEC#timeline):
// each action (Send / Insert newline) holds any subset. `lockedKey` keeps a chip
// checked + disabled (used to guarantee at least one Send key).
function KeyChips({
  label,
  selected,
  onToggle,
  lockedKey,
  isMac,
}: {
  label: string;
  selected: ComposerKey[];
  onToggle: (key: ComposerKey) => void;
  lockedKey?: ComposerKey;
  isMac: boolean;
}) {
  return (
    <div className="flex items-center gap-2 text-sm">
      <span className="w-28 shrink-0 text-slate-600">{label}</span>
      <div className="flex flex-wrap gap-1.5">
        {COMPOSER_KEYS.map((key) => {
          const checked = selected.includes(key);
          const locked = lockedKey === key;
          return (
            <label
              key={key}
              // macOS renders modifier glyphs (⌘ ⇧ ⌥), which read better large;
              // the spelled-out names off macOS sit at the regular label size.
              className={`inline-flex min-w-12 cursor-pointer items-center justify-center rounded-md border px-3 py-1.5 transition-colors ${
                isMac ? "text-lg" : "text-sm"
              } ${
                checked
                  ? "border-primary-400 bg-primary-50 text-primary-700"
                  : "border-slate-200 text-slate-500 hover:bg-slate-50"
              } ${locked ? "cursor-default opacity-70" : ""}`}
            >
              <input
                type="checkbox"
                className="sr-only"
                checked={checked}
                disabled={locked}
                onChange={() => onToggle(key)}
              />
              {composerKeyLabel(key, isMac)}
            </label>
          );
        })}
      </div>
    </div>
  );
}

// Shown when a key is in both Send and Insert-newline: the send action wins (the
// editor's `onEnter` checks the send set first), so that key never inserts a
// newline. Non-blocking — just a heads-up.
function SameKeyWarning() {
  return (
    <p className="flex items-center gap-1.5 text-xs text-amber-600">
      <AlertTriangle size={13} className="shrink-0" />A key is assigned to both
      Send and Insert newline — the send action wins, so that key won't insert a
      newline.
    </p>
  );
}

// Toggle `key` in/out of a key set, returning the canonically-ordered result, or
// `null` when the change is rejected (would empty a set that must stay non-empty).
function toggledSet(
  set: ComposerKey[],
  key: ComposerKey,
  keepNonEmpty: boolean,
): ComposerKey[] | null {
  const next = set.includes(key) ? set.filter((k) => k !== key) : [...set, key];
  if (keepNonEmpty && next.length === 0) return null;
  return orderComposerKeys(next);
}

// Full-screen settings. Replaces the old
// gear-opens-the-folder-picker shortcut with a real screen. It reads as an
// overlay that opened rather than a navigated page: dismissed by the top-right
// close button or Escape (not a breadcrumb). The only setting so far is the
// vault root; changing it does not move existing files and takes effect on the
// next launch (documented first-cut limitation — surfaced inline below).
export function SettingsScreen({
  settings,
  loading,
  hasFileSystem,
  pathsEditable,
  onClose,
  onChangeVault,
  onChangeCommandsDir,
  onUpdateSettings,
}: Props) {
  // UA-aware (not the Electron-only `platform.isMac`) so the composer-key chips
  // read as ⌘⏎ / ⇧⏎ on a macOS browser too, matching the desktop build.
  const isMac = isMacPlatform();
  const vaultRoot = settings?.vaultRoot ?? null;
  const commandsDir = settings?.commandsDir ?? null;
  const hintBar = settings?.hintBar ?? true;
  const spellCheck = settings?.spellCheck ?? false;
  const theme = resolveTheme(settings?.theme);
  const todoSplit = resolveSplit(settings?.todoSplit);
  const dailySplit = resolveSplit(settings?.dailySplit);
  const confirm = useConfirm();
  // Bumped after a layout confirm resolves so the controlled <select> re-renders
  // back to its bound value — otherwise a *cancelled* change would leave the
  // native dropdown showing the rejected option (no settings change → no re-render).
  const [, forceRerender] = useState(0);

  // Changing a date-folder granularity is a "does not move existing files, takes
  // effect after a restart" change (like the vault root), so warn before applying.
  const changeSplit = async (kind: "todo" | "daily", g: SplitGranularity) => {
    if (g === (kind === "todo" ? todoSplit : dailySplit)) return;
    const ok = await confirm({
      title: "Change directory layout?",
      body: "Existing files will not be moved. New files use the selected layout, and the change takes effect after a restart.",
      confirmLabel: "Change",
    });
    if (ok) {
      onUpdateSettings(kind === "todo" ? { todoSplit: g } : { dailySplit: g });
    } else {
      forceRerender((n) => n + 1);
    }
  };
  // The composer's resolved send/newline pair, and the reply pair (which matches
  // the composer by default — a two-tier setting below).
  const composerKeys = resolveComposerKeys(settings);
  const { pair: replyKeys, matchesComposer: replyMatchesComposer } =
    resolveReplyKeys(settings, composerKeys);

  // Trap Tab within the screen and restore focus to the opener on close;
  // it reads as a modal that took over the column.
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
              {/* Vault / Commands folders need a filesystem + OS folder picker;
                  hide them in the web / test builds where they're no-ops. */}
              {hasFileSystem && (
                <>
                  <section className="space-y-3">
                    <div>
                      <h2 className="text-sm font-semibold text-slate-700">
                        Vault folder
                      </h2>
                      <p className="mt-1 text-sm text-slate-500">
                        The root directory for the Markdown file tree (tasks,
                        daily logs, and wiki pages).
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
                      {pathsEditable && (
                        <button
                          type="button"
                          onClick={onChangeVault}
                          className="flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <FolderOpen size={16} /> Change…
                        </button>
                      )}
                    </div>

                    <p className="text-xs text-slate-400">
                      {pathsEditable ? (
                        "Changing the folder does not move existing files and takes effect after a restart."
                      ) : (
                        <>
                          Configured via the{" "}
                          <kbd className="rounded border border-slate-200 bg-slate-50 px-1 py-0.5 font-mono text-xs text-slate-500">
                            TODAILY_VAULT_ROOT
                          </kbd>{" "}
                          environment variable (read-only).
                        </>
                      )}
                    </p>
                  </section>

                  <section className="space-y-3">
                    <div>
                      <h2 className="text-sm font-semibold text-slate-700">
                        Commands folder
                      </h2>
                      <p className="mt-1 text-sm text-slate-500">
                        A directory of executable scripts you can run from the
                        command palette (
                        <kbd className="rounded border border-slate-200 bg-slate-50 px-1 py-0.5 font-mono text-xs text-slate-500">
                          {isMac ? "⌘K" : "Ctrl+K"}
                        </kbd>
                        ). Each script prints JSON describing what to do (append
                        a log entry, register a daily task). Leave unset to turn
                        the feature off.
                      </p>
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="min-w-0 flex-1 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
                        {commandsDir ? (
                          <span className="block truncate font-mono text-slate-700">
                            {commandsDir}
                          </span>
                        ) : (
                          <span className="text-slate-400">
                            Not set (disabled)
                          </span>
                        )}
                      </div>
                      {pathsEditable && (
                        <button
                          type="button"
                          onClick={onChangeCommandsDir}
                          className="flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <FolderOpen size={16} /> Change…
                        </button>
                      )}
                    </div>

                    <p className="text-xs text-slate-400">
                      {!pathsEditable && (
                        <>
                          Configured via the{" "}
                          <kbd className="rounded border border-slate-200 bg-slate-50 px-1 py-0.5 font-mono text-xs text-slate-500">
                            TODAILY_COMMANDS_DIR
                          </kbd>{" "}
                          environment variable (read-only).{" "}
                        </>
                      )}
                      Scripts must be executable and have a shebang. Declare a
                      name, description, and arguments with{" "}
                      <kbd className="rounded border border-slate-200 bg-slate-50 px-1 py-0.5 font-mono text-xs text-slate-500">
                        @todaily.*
                      </kbd>{" "}
                      comments.
                    </p>
                  </section>

                  <section className="space-y-3">
                    <div>
                      <h2 className="text-sm font-semibold text-slate-700">
                        Directory layout
                      </h2>
                      <p className="mt-1 text-sm text-slate-500">
                        How Markdown files are grouped into date folders under
                        the vault. Chosen separately for tasks and daily logs.
                      </p>
                    </div>

                    {(
                      [
                        { kind: "todo", label: "Task files", value: todoSplit },
                        {
                          kind: "daily",
                          label: "Daily log files",
                          value: dailySplit,
                        },
                      ] as const
                    ).map(({ kind, label, value }) => (
                      <label
                        key={kind}
                        className="flex items-center justify-between gap-3 text-sm"
                      >
                        <span className="text-slate-600">{label}</span>
                        <select
                          value={value}
                          onChange={(e) =>
                            changeSplit(
                              kind,
                              e.target.value as SplitGranularity,
                            )
                          }
                          className="cursor-pointer rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-700 hover:bg-slate-50 focus:border-primary-400 focus:outline-none"
                        >
                          {SPLIT_GRANULARITIES.map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.label} (
                              {g.example.replace("todo/", `${kind}/`)})
                            </option>
                          ))}
                        </select>
                      </label>
                    ))}

                    <p className="text-xs text-slate-400">
                      Changing the layout does not move existing files and takes
                      effect after a restart.
                    </p>
                  </section>
                </>
              )}

              <section className="space-y-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-700">
                    Composer keys
                  </h2>
                  <p className="mt-1 text-sm text-slate-500">
                    Pick which Enter combos send a message and which insert a
                    newline in the activity-log composer. Each accepts more than
                    one.
                  </p>
                </div>

                <div className="space-y-2">
                  <KeyChips
                    label="Send"
                    isMac={isMac}
                    selected={composerKeys.send}
                    lockedKey={
                      composerKeys.send.length === 1
                        ? composerKeys.send[0]
                        : undefined
                    }
                    onToggle={(key) => {
                      const next = toggledSet(composerKeys.send, key, true);
                      if (next) onUpdateSettings({ sendKeys: next });
                    }}
                  />
                  <KeyChips
                    label="Insert newline"
                    isMac={isMac}
                    selected={composerKeys.newline}
                    onToggle={(key) => {
                      const next = toggledSet(composerKeys.newline, key, false);
                      if (next) onUpdateSettings({ newlineKeys: next });
                    }}
                  />
                </div>

                {composerKeys.send.some((k) =>
                  composerKeys.newline.includes(k),
                ) && <SameKeyWarning />}

                <p className="text-xs text-slate-400">
                  When Send includes Enter, the composer shows a per-message
                  toggle to temporarily insert newlines with Enter.
                </p>
              </section>

              <section className="space-y-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-700">
                    Reply keys
                  </h2>
                  <p className="mt-1 text-sm text-slate-500">
                    The same keys for replying inside a comment or note thread.
                  </p>
                </div>

                <div className="space-y-2">
                  {/* Tier 1: follow the composer, or pick a reply-only pair. */}
                  <label className="flex cursor-pointer items-center gap-2.5 rounded-md border border-slate-200 px-3 py-2 text-sm has-checked:border-primary-400 has-checked:bg-primary-50">
                    <input
                      type="radio"
                      name="replyMode"
                      checked={replyMatchesComposer}
                      onChange={() =>
                        onUpdateSettings({
                          replySendKeys: null,
                          replyNewlineKeys: null,
                        })
                      }
                      className="size-4 cursor-pointer accent-primary-600"
                    />
                    <span className="text-slate-700">Match the composer</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2.5 rounded-md border border-slate-200 px-3 py-2 text-sm has-checked:border-primary-400 has-checked:bg-primary-50">
                    <input
                      type="radio"
                      name="replyMode"
                      checked={!replyMatchesComposer}
                      // Seed the explicit pair from the composer so flipping to
                      // "custom" doesn't change behavior until a key is changed.
                      onChange={() =>
                        onUpdateSettings({
                          replySendKeys: composerKeys.send,
                          replyNewlineKeys: composerKeys.newline,
                        })
                      }
                      className="size-4 cursor-pointer accent-primary-600"
                    />
                    <span className="text-slate-700">Use custom keys</span>
                  </label>

                  {/* Tier 2: the explicit pair, shown only when chosen. */}
                  {!replyMatchesComposer && (
                    <div className="ml-6 space-y-2 border-l-2 border-slate-100 pl-3 pt-1">
                      <KeyChips
                        label="Send"
                        isMac={isMac}
                        selected={replyKeys.send}
                        lockedKey={
                          replyKeys.send.length === 1
                            ? replyKeys.send[0]
                            : undefined
                        }
                        onToggle={(key) => {
                          const next = toggledSet(replyKeys.send, key, true);
                          if (next) onUpdateSettings({ replySendKeys: next });
                        }}
                      />
                      <KeyChips
                        label="Insert newline"
                        isMac={isMac}
                        selected={replyKeys.newline}
                        onToggle={(key) => {
                          const next = toggledSet(
                            replyKeys.newline,
                            key,
                            false,
                          );
                          if (next)
                            onUpdateSettings({ replyNewlineKeys: next });
                        }}
                      />
                      {replyKeys.send.some((k) =>
                        replyKeys.newline.includes(k),
                      ) && <SameKeyWarning />}
                    </div>
                  )}
                </div>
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

                <label className="flex cursor-pointer items-center gap-2.5 rounded-md border border-slate-200 px-3 py-2 text-sm has-checked:border-primary-400 has-checked:bg-primary-50">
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

              <section className="space-y-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-700">
                    Spellcheck
                  </h2>
                  <p className="mt-1 text-sm text-slate-500">
                    Underline misspelled words in the editor and every text
                    field, using the system spellchecker.
                  </p>
                </div>

                <label className="flex cursor-pointer items-center gap-2.5 rounded-md border border-slate-200 px-3 py-2 text-sm has-checked:border-primary-400 has-checked:bg-primary-50">
                  <input
                    type="checkbox"
                    checked={spellCheck}
                    onChange={(e) =>
                      onUpdateSettings({ spellCheck: e.target.checked })
                    }
                    className="size-4 cursor-pointer accent-primary-600"
                  />
                  <span className="text-slate-700">
                    Check spelling as I type
                  </span>
                </label>
              </section>

              <section className="space-y-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-700">
                    Accent color
                  </h2>
                  <p className="mt-1 text-sm text-slate-500">
                    The brand accent used for selections, toggles, and editor
                    links. Applies immediately.
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  {THEMES.map((t) => {
                    const selected = t.id === theme;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => onUpdateSettings({ theme: t.id })}
                        aria-pressed={selected}
                        className={`flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm transition-colors ${
                          selected
                            ? "border-primary-400 bg-primary-50 text-primary-700"
                            : "border-slate-200 text-slate-600 hover:bg-slate-50"
                        }`}
                      >
                        <span
                          className="size-4 rounded-full ring-1 ring-black/10"
                          style={{ backgroundColor: t.swatch }}
                        />
                        {t.label}
                      </button>
                    );
                  })}
                </div>
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

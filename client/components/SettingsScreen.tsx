import { AlertTriangle, FolderOpen, X } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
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

// A settings group: a heading + description over its controls (used ×8 below).
function SettingsSection({
  title,
  description,
  children,
}: {
  title: string;
  description: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-sm font-semibold text-slate-700">{title}</h2>
        <p className="mt-1 text-sm text-slate-500">{description}</p>
      </div>
      {children}
    </section>
  );
}

// Inline monospace key / token chip used throughout the settings copy (×5).
function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded border border-slate-200 bg-slate-50 px-1 py-0.5 font-mono text-xs text-slate-500">
      {children}
    </kbd>
  );
}

// A bordered, has-checked-highlighted toggle row (a checkbox or radio + label).
function ChoiceRow({
  type,
  name,
  checked,
  onChange,
  children,
}: {
  type: "checkbox" | "radio";
  name?: string;
  checked: boolean;
  onChange: () => void;
  children: ReactNode;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-2.5 rounded-md border border-slate-200 px-3 py-2 text-sm has-checked:border-primary-400 has-checked:bg-primary-50">
      <input
        type={type}
        name={name}
        checked={checked}
        onChange={onChange}
        className="size-4 cursor-pointer accent-primary-600"
      />
      <span className="text-slate-700">{children}</span>
    </label>
  );
}

// The path display box + optional "Change…" button shared by the Vault and
// Commands folder settings (their surrounding copy differs; this row doesn't).
function FolderPathSetting({
  path,
  emptyLabel,
  editable,
  onChange,
}: {
  path: string | null;
  emptyLabel: string;
  editable: boolean;
  onChange: () => void;
}) {
  return (
    <div className="flex items-center gap-3">
      <div className="min-w-0 flex-1 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm">
        {path ? (
          <span className="block truncate font-mono text-slate-700">
            {path}
          </span>
        ) : (
          <span className="text-slate-400">{emptyLabel}</span>
        )}
      </div>
      {editable && (
        <button
          type="button"
          onClick={onChange}
          className="flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <FolderOpen size={16} /> Change…
        </button>
      )}
    </div>
  );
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
                  <SettingsSection
                    title="Vault folder"
                    description="The root directory for the Markdown file tree (tasks, daily logs, and wiki pages)."
                  >
                    <FolderPathSetting
                      path={vaultRoot}
                      emptyLabel="Not set (using default)"
                      editable={pathsEditable}
                      onChange={onChangeVault}
                    />
                    <p className="text-xs text-slate-400">
                      {pathsEditable ? (
                        "Changing the folder does not move existing files and takes effect after a restart."
                      ) : (
                        <>
                          Configured via the <Kbd>TODAILY_VAULT_ROOT</Kbd>{" "}
                          environment variable (read-only).
                        </>
                      )}
                    </p>
                  </SettingsSection>

                  <SettingsSection
                    title="Commands folder"
                    description={
                      <>
                        A directory of executable scripts you can run from the
                        command palette (<Kbd>{isMac ? "⌘K" : "Ctrl+K"}</Kbd>).
                        Each script prints JSON describing what to do (append a
                        log entry, register a daily task). Leave unset to turn
                        the feature off.
                      </>
                    }
                  >
                    <FolderPathSetting
                      path={commandsDir}
                      emptyLabel="Not set (disabled)"
                      editable={pathsEditable}
                      onChange={onChangeCommandsDir}
                    />
                    <p className="text-xs text-slate-400">
                      {!pathsEditable && (
                        <>
                          Configured via the <Kbd>TODAILY_COMMANDS_DIR</Kbd>{" "}
                          environment variable (read-only).{" "}
                        </>
                      )}
                      Scripts must be executable and have a shebang. Declare a
                      name, description, and arguments with{" "}
                      <Kbd>@todaily.*</Kbd> comments.
                    </p>
                  </SettingsSection>

                  <SettingsSection
                    title="Directory layout"
                    description="How Markdown files are grouped into date folders under the vault. Chosen separately for tasks and daily logs."
                  >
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
                  </SettingsSection>
                </>
              )}

              <SettingsSection
                title="Composer keys"
                description="Pick which Enter combos send a message and which insert a newline in the activity-log composer. Each accepts more than one."
              >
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
              </SettingsSection>

              <SettingsSection
                title="Reply keys"
                description="The same keys for replying inside a comment or note thread."
              >
                <div className="space-y-2">
                  {/* Tier 1: follow the composer, or pick a reply-only pair. */}
                  <ChoiceRow
                    type="radio"
                    name="replyMode"
                    checked={replyMatchesComposer}
                    onChange={() =>
                      onUpdateSettings({
                        replySendKeys: null,
                        replyNewlineKeys: null,
                      })
                    }
                  >
                    Match the composer
                  </ChoiceRow>
                  {/* Seed the explicit pair from the composer so flipping to
                      "custom" doesn't change behavior until a key is changed. */}
                  <ChoiceRow
                    type="radio"
                    name="replyMode"
                    checked={!replyMatchesComposer}
                    onChange={() =>
                      onUpdateSettings({
                        replySendKeys: composerKeys.send,
                        replyNewlineKeys: composerKeys.newline,
                      })
                    }
                  >
                    Use custom keys
                  </ChoiceRow>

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
              </SettingsSection>

              <SettingsSection
                title="Keyboard hint bar"
                description={
                  <>
                    A one-line footer showing the keys you can press in the
                    focused pane. Full list is always under <Kbd>?</Kbd>.
                  </>
                }
              >
                <ChoiceRow
                  type="checkbox"
                  checked={hintBar}
                  onChange={() => onUpdateSettings({ hintBar: !hintBar })}
                >
                  Show the keyboard hint bar at the bottom
                </ChoiceRow>
              </SettingsSection>

              <SettingsSection
                title="Spellcheck"
                description="Underline misspelled words in the editor and every text field, using the system spellchecker."
              >
                <ChoiceRow
                  type="checkbox"
                  checked={spellCheck}
                  onChange={() => onUpdateSettings({ spellCheck: !spellCheck })}
                >
                  Check spelling as I type
                </ChoiceRow>
              </SettingsSection>

              <SettingsSection
                title="Accent color"
                description="The brand accent used for selections, toggles, and editor links. Applies immediately."
              >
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
              </SettingsSection>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

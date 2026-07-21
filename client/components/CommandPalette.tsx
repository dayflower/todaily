import { ChevronLeft, Loader2, Terminal } from "lucide-react";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { InternalCommand } from "../lib/shortcuts";
import { useFocusTrap } from "../lib/useFocusTrap";
import type { SlashCommand } from "../store/types";

interface Props {
  /** Whether a commands directory is configured (the external-scripts feature). */
  configured: boolean;
  /** The built-in app commands, always listed (sorted in with the scripts). */
  internalCommands: InternalCommand[];
  /** Run a built-in command by its action id (no args; closes the palette). */
  onRunInternal: (id: string) => void;
  /** Load the commands in the configured directory (re-scanned on open). */
  listCommands: () => Promise<SlashCommand[]>;
  /**
   * Run a script command with positional args (resolved by its path-derived
   * `id`; the display name may be shared by two files). App owns the run +
   * validation + dispatch + toast; it resolves `true` when the command
   * succeeded (so the palette can close) and `false` on failure (the palette
   * stays open).
   */
  onRun: (cmd: SlashCommand, args: string[]) => Promise<boolean>;
  /** Close the palette without running anything. */
  onClose: () => void;
  /** Jump to Settings to configure the commands directory. */
  onConfigure: () => void;
}

// One row in the palette: a built-in app command or a user script. `name` is the
// display/sort key (the internal label or the script name).
type Entry =
  | { kind: "internal"; name: string; cmd: InternalCommand }
  | { kind: "external"; name: string; cmd: SlashCommand };

// The ⌘K Command palette (SPEC#commands). A centered modal that lists the
// executable scripts in the configured commands directory and runs the one the
// user picks: filter as you type, ↑/↓ to move, Enter to select. A command that
// declares arguments swaps to a small form to collect them (in argv order)
// before running. Modeled on ShortcutHelp's overlay (backdrop click / Escape to
// close, Tab trapped within).
export function CommandPalette({
  configured,
  internalCommands,
  onRunInternal,
  listCommands,
  onRun,
  onClose,
  onConfigure,
}: Props) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef);
  // The scrolling list region — used to keep the keyboard-highlighted row in view.
  const listRef = useRef<HTMLDivElement>(null);

  // `null` while the first scan is in flight; an array once it resolves.
  const [commands, setCommands] = useState<SlashCommand[] | null>(null);
  const [query, setQuery] = useState("");
  // The highlighted row index, or -1 for "nothing selected". It starts at -1 and
  // stays there while the box is empty, so an accidental Enter on an untouched
  // palette runs nothing — a selection appears only once you type or arrow down.
  const [highlight, setHighlight] = useState(-1);
  // The command whose argument form is showing (`null` = the list view).
  const [argsFor, setArgsFor] = useState<SlashCommand | null>(null);
  const [argValues, setArgValues] = useState<string[]>([]);
  // The name of the command currently executing (`null` = idle). While set, the
  // palette shows a running view so the user can't fire it again by mistake.
  const [runningName, setRunningName] = useState<string | null>(null);
  const running = runningName !== null;

  // Scan the directory once when the palette opens.
  useEffect(() => {
    if (!configured) {
      setCommands([]);
      return;
    }
    let live = true;
    listCommands()
      .then((cmds) => {
        if (live) setCommands(cmds);
      })
      .catch(() => {
        if (live) setCommands([]);
      });
    return () => {
      live = false;
    };
  }, [configured, listCommands]);

  // Built-in commands and the user's scripts share one list, sorted together by
  // display name (case-insensitive) — internal entries are tagged so a row reads
  // as built-in vs. script. Scripts append once they load; the internal commands
  // are there from the first paint.
  const allEntries = useMemo<Entry[]>(() => {
    const internal: Entry[] = internalCommands.map((cmd) => ({
      kind: "internal",
      name: cmd.label,
      cmd,
    }));
    const external: Entry[] = (commands ?? []).map((cmd) => ({
      kind: "external",
      name: cmd.name,
      cmd,
    }));
    return [...internal, ...external].sort((a, b) =>
      a.name.toLowerCase().localeCompare(b.name.toLowerCase()),
    );
  }, [internalCommands, commands]);

  // Filter by name / description; a leading "/" the user types is ignored so
  // typing "/sched" works (the palette is conceptually the slash-command surface).
  const filtered = useMemo(() => {
    const q = query.replace(/^\//, "").trim().toLowerCase();
    if (q === "") return allEntries;
    return allEntries.filter((e) =>
      e.kind === "internal"
        ? e.cmd.label.toLowerCase().includes(q)
        : e.cmd.name.toLowerCase().includes(q) ||
          (e.cmd.description?.toLowerCase().includes(q) ?? false),
    );
  }, [allEntries, query]);

  // Keep the highlight in range as the filtered set shrinks/grows; preserve the
  // "nothing selected" sentinel (-1) rather than forcing it onto the first row.
  useEffect(() => {
    setHighlight((h) => (h < 0 ? -1 : Math.min(h, filtered.length - 1)));
  }, [filtered.length]);

  // Keep the highlighted row in view as ↑/↓ walk past the visible edge of the
  // scrolling list. `block: "nearest"` is a no-op when the row is already on
  // screen, so mouse-driven highlight changes don't yank the scroll position.
  useEffect(() => {
    if (highlight < 0) return;
    listRef.current
      ?.querySelector('[data-highlighted="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [highlight]);

  // Typing pre-selects the top match (so Enter runs it); clearing the box drops
  // back to "nothing selected".
  const onQueryChange = (value: string) => {
    setQuery(value);
    setHighlight(value.replace(/^\//, "").trim() === "" ? -1 : 0);
  };

  // Select a row. Internal commands run immediately (no args) and close. A script
  // runs immediately when it declares no args, else opens its argument form seeded
  // with empty values.
  const select = useCallback(
    (entry: Entry) => {
      if (running) return; // a run is already in flight — ignore re-entry
      if (entry.kind === "internal") {
        onRunInternal(entry.cmd.id);
        onClose();
        return;
      }
      const cmd = entry.cmd;
      if (cmd.args.length === 0) {
        setRunningName(cmd.name);
        void onRun(cmd, []).then((ok) => {
          setRunningName(null);
          if (ok) onClose();
        });
        return;
      }
      setArgsFor(cmd);
      setArgValues(cmd.args.map(() => ""));
    },
    [running, onRunInternal, onRun, onClose],
  );

  const submitArgs = useCallback(() => {
    if (!argsFor || running) return;
    setRunningName(argsFor.name);
    void onRun(argsFor, argValues).then((ok) => {
      setRunningName(null);
      if (ok) onClose();
    });
  }, [argsFor, argValues, running, onRun, onClose]);

  // List-view key handling on the search input: arrows move the highlight,
  // Enter selects, Escape closes.
  const onListKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      // From "nothing selected" land on the first row, else step down (wrap).
      setHighlight((h) =>
        filtered.length ? (h < 0 ? 0 : (h + 1) % filtered.length) : -1,
      );
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlight((h) =>
        filtered.length
          ? h < 0
            ? filtered.length - 1
            : (h - 1 + filtered.length) % filtered.length
          : -1,
      );
    } else if (e.key === "Enter") {
      e.preventDefault();
      // Run only an explicitly-selected row; Enter on an untouched box is a no-op.
      const entry = highlight >= 0 ? filtered[highlight] : undefined;
      if (entry) select(entry);
    }
  };

  return (
    <div
      className="animate-fade-in fixed inset-0 z-50 grid place-items-start justify-center bg-slate-900/30 p-6 pt-[12vh]"
      // Don't let a backdrop click dismiss the palette mid-run — the command is
      // already executing; closing here would hide that it's in flight.
      onClick={running ? undefined : onClose}
      role="presentation"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="animate-pop-in flex max-h-[70vh] w-xl max-w-[calc(100vw-3rem)] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl focus:outline-none"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
      >
        {running ? (
          // --- Running ------------------------------------------------------
          // Replaces the list/form while the command executes, so it's obvious
          // something is in flight and the command can't be fired again.
          <div className="flex items-center gap-3 px-4 py-6 text-sm text-slate-600">
            <Loader2
              size={18}
              className="shrink-0 animate-spin text-primary-500"
            />
            <span>
              Running{" "}
              <span className="font-medium text-slate-700">{runningName}</span>…
            </span>
          </div>
        ) : argsFor ? (
          // --- Argument form ------------------------------------------------
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitArgs();
            }}
          >
            <div className="flex items-center gap-2 border-b border-slate-200 px-4 py-3">
              <button
                type="button"
                onClick={() => setArgsFor(null)}
                className="grid size-7 shrink-0 cursor-pointer place-items-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                aria-label="Back to commands"
              >
                <ChevronLeft size={18} />
              </button>
              <Terminal size={16} className="shrink-0 text-slate-400" />
              <span className="truncate font-medium text-slate-700">
                {argsFor.name}
              </span>
            </div>
            <div className="space-y-3 px-4 py-4">
              {argsFor.args.map((arg, i) => (
                <label key={arg.name} className="block">
                  <span className="mb-1 block text-xs font-medium text-slate-500">
                    {arg.name}
                  </span>
                  <input
                    type="text"
                    // The first field gets focus when the form opens.
                    // biome-ignore lint/a11y/noAutofocus: focus the first arg on open
                    autoFocus={i === 0}
                    value={argValues[i] ?? ""}
                    placeholder={arg.placeholder ?? ""}
                    onChange={(e) =>
                      setArgValues((prev) => {
                        const next = [...prev];
                        next[i] = e.target.value;
                        return next;
                      })
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Escape" && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        setArgsFor(null);
                      }
                    }}
                    className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm focus:border-primary-400 focus:outline-none"
                  />
                </label>
              ))}
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 px-4 py-3">
              <button
                type="button"
                onClick={() => setArgsFor(null)}
                className="cursor-pointer rounded-md px-3 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-100"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={running}
                className="cursor-pointer rounded-md bg-primary-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-primary-700 disabled:cursor-default disabled:opacity-50"
              >
                Run
              </button>
            </div>
          </form>
        ) : (
          // --- Command list -------------------------------------------------
          <>
            <div className="flex items-center gap-2 border-b border-slate-200 px-4 py-3">
              <Terminal size={16} className="shrink-0 text-slate-400" />
              <input
                type="text"
                // biome-ignore lint/a11y/noAutofocus: the palette is a typed search
                autoFocus
                value={query}
                onChange={(e) => onQueryChange(e.target.value)}
                onKeyDown={onListKeyDown}
                placeholder="Run a command…"
                className="w-full bg-transparent text-sm text-slate-700 placeholder:text-slate-400 focus:outline-none"
              />
            </div>
            <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto py-1">
              {filtered.length === 0 ? (
                <div className="px-4 py-6 text-center text-sm text-slate-400">
                  No matching commands.
                </div>
              ) : (
                <ul>
                  {filtered.map((entry, i) => {
                    const key =
                      entry.kind === "internal"
                        ? `i:${entry.cmd.id}`
                        : `x:${entry.cmd.id}`;
                    return (
                      <li key={key}>
                        <button
                          type="button"
                          onClick={() => select(entry)}
                          onMouseMove={() => setHighlight(i)}
                          data-highlighted={i === highlight}
                          className={`flex w-full cursor-pointer items-center gap-3 px-4 py-2 text-left ${
                            i === highlight ? "bg-slate-100" : ""
                          }`}
                        >
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium text-slate-700">
                              {entry.name}
                            </span>
                            {entry.kind === "external" &&
                              entry.cmd.description && (
                                <span className="block truncate text-xs text-slate-400">
                                  {entry.cmd.description}
                                </span>
                              )}
                          </span>
                          {entry.kind === "internal" ? (
                            // Built-in: show its keyboard shortcut, if any.
                            entry.cmd.keyLabel && (
                              <kbd className="shrink-0 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-sans text-xs text-slate-400">
                                {entry.cmd.keyLabel}
                              </kbd>
                            )
                          ) : (
                            // User script: a "script" tag distinguishes it from a
                            // built-in, plus the arg count when it takes inputs.
                            <span className="flex shrink-0 items-center gap-2 text-xs text-slate-400">
                              {entry.cmd.args.length > 0 && (
                                <span>
                                  {entry.cmd.args.length} arg
                                  {entry.cmd.args.length > 1 ? "s" : ""}
                                </span>
                              )}
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium uppercase tracking-wide text-[10px] text-slate-500">
                                script
                              </span>
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
            {!configured && (
              // The external-scripts feature is off; keep it discoverable without
              // hiding the built-in commands that are always available.
              <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-4 py-2 text-xs text-slate-400">
                <span>Add your own scripts as commands.</span>
                <button
                  type="button"
                  onClick={onConfigure}
                  className="shrink-0 cursor-pointer rounded-md border border-slate-300 px-2 py-1 font-medium text-slate-600 hover:bg-slate-50"
                >
                  Open Settings
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

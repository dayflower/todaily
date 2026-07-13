import {
  DndContext,
  type DragEndEvent,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  Check,
  FileText,
  GripVertical,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useConfirm } from "../contexts/ConfirmContext";
import { useSpellCheck } from "../contexts/SpellCheckContext";
import { dailyTaskHasContent } from "../domain/dailyTaskMarkdown";
import { parseDailyTaskLines } from "../domain/parseDailyTasks";
import type { DailyTask } from "../domain/types";
import { DoneCheckbox } from "./DoneCheckbox";
import { useHoverPopover } from "./HoverCard";
import type { DragProps } from "./ItemRow";
import { StarButton } from "./StarButton";
import { Tooltip } from "./Tooltip";

interface Props {
  dailyTasks: DailyTask[];
  /** Open a daily task's notes page (`#/daily-task/:id`). */
  onOpen: (id: string) => void;
  /** Append new daily tasks from the popover draft (parsed → titles). */
  onAddDailyTasks: (titles: string[]) => void;
  /** Toggle a daily task's manual completion flag. */
  onToggleDone: (id: string) => void;
  /** Toggle a daily task's importance (star). */
  onToggleStar: (id: string) => void;
  /** Rename a daily task in place. */
  onRename: (id: string, title: string) => void;
  /** Delete a daily task. */
  onDelete: (id: string) => void;
  /** Reorder dailyTasks: move `dragId` into `targetId`'s slot. */
  onReorder: (dragId: string, targetId: string) => void;
  /**
   * A monotonically increasing counter; each bump opens the registration
   * popover. Driven by the "New daily task" shortcut (⌘T) so App can pop it
   * without owning the popover's own open/close state.
   */
  openRegisterSignal?: number;
  // Keyboard cursor: the cursored daily task id.
  cursorId?: string | null;
  // Whether the daily tasks region is the active keyboard region — underlines the
  // header to mark the focused pane (mirrors the timeline / comments panes).
  active?: boolean;
}

// The right-pane Daily tasks list (day-scoped). A header with an add button that
// opens the registration popover (a multi-line textarea — one daily task per line,
// markers like `- ` / `- [ ] ` stripped — that *appends* new daily tasks), over a
// list of rows. Each row has a leading checkbox (manual completion), a title that
// opens its notes page, and hover-revealed rename / delete.
export function DailyTaskPane({
  dailyTasks,
  onOpen,
  onAddDailyTasks,
  onToggleDone,
  onToggleStar,
  onRename,
  onDelete,
  onReorder,
  openRegisterSignal,
  cursorId,
  active = false,
}: Props) {
  const [adding, setAdding] = useState(false);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
  );
  const onDragEnd = (e: DragEndEvent) => {
    const { active: dragged, over } = e;
    if (over && dragged.id !== over.id) {
      onReorder(String(dragged.id), String(over.id));
    }
  };

  // Open the registration popover when the shortcut bumps the signal (skip the
  // initial mount value so it only reacts to actual presses).
  const lastSignal = useRef(openRegisterSignal);
  useEffect(() => {
    if (openRegisterSignal !== lastSignal.current) {
      lastSignal.current = openRegisterSignal;
      setAdding(true);
    }
  }, [openRegisterSignal]);

  return (
    <aside
      data-pane="daily-task"
      // Fills the right column's height; its width + left border live on the
      // wrapping column (App), which also stacks the Comments pane below it.
      className="relative z-20 flex min-h-0 flex-1 flex-col bg-slate-50"
    >
      <header
        className={`flex h-11 shrink-0 items-center justify-between border-b-2 bg-slate-100 px-3 transition-colors ${
          // Underline while this is the active keyboard region — the focused-pane
          // cue. Inactive, a 1px slate-200 separator (drawn as a shadow so the
          // reserved border-b-2 keeps the height from shifting); active, the amber
          // border overrides it.
          active
            ? "border-primary-400"
            : "border-transparent shadow-[0_1px_0_0_var(--color-slate-200)]"
        }`}
      >
        <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
          Daily tasks
        </h2>
        <Tooltip label="Register daily tasks">
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="grid size-7 cursor-pointer place-items-center rounded-lg text-slate-400 hover:bg-slate-200 hover:text-slate-600"
          >
            <Plus size={16} />
          </button>
        </Tooltip>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pt-2 pb-2">
        {dailyTasks.length === 0 ? (
          <div className="grid h-full place-items-center px-3 text-center text-slate-400">
            <p className="text-sm">No daily tasks today.</p>
          </div>
        ) : (
          <DndContext sensors={sensors} onDragEnd={onDragEnd}>
            <SortableContext
              items={dailyTasks.map((m) => m.id)}
              strategy={verticalListSortingStrategy}
            >
              <ul className="space-y-0.5">
                {dailyTasks.map((m) => (
                  <SortableDailyTaskRow
                    key={m.id}
                    dailyTask={m}
                    onOpen={onOpen}
                    onToggleDone={onToggleDone}
                    onToggleStar={onToggleStar}
                    onRename={onRename}
                    onDelete={onDelete}
                    isCursor={m.id === cursorId}
                  />
                ))}
              </ul>
            </SortableContext>
          </DndContext>
        )}
      </div>

      {adding && (
        <DailyTaskComposer
          onCancel={() => setAdding(false)}
          onAdd={(text) => {
            onAddDailyTasks(parseDailyTaskLines(text));
            setAdding(false);
          }}
        />
      )}
    </aside>
  );
}

interface DailyTaskRowProps {
  dailyTask: DailyTask;
  onOpen: (id: string) => void;
  onToggleDone: (id: string) => void;
  onToggleStar: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
  // Keyboard cursor: draw the ring on the cursored row.
  isCursor?: boolean;
  // dnd-kit sortable wiring, supplied by SortableDailyTaskRow.
  drag?: DragProps;
}

// A single dailyTask row wired into dnd-kit sortable (mirrors ListView's
// SortableRow). DailyTasks are flat, so every row is draggable.
function SortableDailyTaskRow(props: DailyTaskRowProps) {
  const {
    setNodeRef,
    setActivatorNodeRef,
    attributes,
    listeners,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: props.dailyTask.id });

  return (
    <DailyTaskRow
      {...props}
      drag={{
        setNodeRef,
        setActivatorNodeRef,
        attributes,
        listeners,
        style: { transform: CSS.Transform.toString(transform), transition },
        isDragging,
      }}
    />
  );
}

// One dailyTask row: a leading completion checkbox, the title (click → notes
// page; the rename pencil swaps it for an inline input), and a hover delete.
function DailyTaskRow({
  dailyTask,
  onOpen,
  onToggleDone,
  onToggleStar,
  onRename,
  onDelete,
  isCursor,
  drag,
}: DailyTaskRowProps) {
  const spellCheck = useSpellCheck();
  const confirm = useConfirm();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(dailyTask.title);

  // Full-title popover, shown only when the row's title is actually clipped
  // (mirrors the ItemRow / HorizonRow titles).
  const titleHover = useHoverPopover(dailyTask.title, { whenTruncated: true });

  const startEdit = () => {
    setDraft(dailyTask.title);
    setEditing(true);
  };
  const commit = () => {
    const t = draft.trim();
    if (t && t !== dailyTask.title) onRename(dailyTask.id, t);
    setEditing(false);
  };

  return (
    <li
      ref={drag?.setNodeRef}
      style={drag?.style}
      data-daily-task-cursor-id={dailyTask.id}
      className={[
        "group relative flex items-center gap-1.5 rounded px-1.5 py-1",
        isCursor
          ? "bg-primary-50/60 ring-1 ring-primary-300"
          : "hover:bg-slate-200/60",
        drag?.isDragging ? "opacity-50" : "",
      ].join(" ")}
    >
      {/* drag handle */}
      {drag && (
        <Tooltip label="Drag to reorder">
          <span
            ref={drag.setActivatorNodeRef}
            {...drag.attributes}
            {...drag.listeners}
            data-drag-handle
            className="-ml-0.5 shrink-0 cursor-grab text-slate-300 group-hover:text-slate-400"
          >
            <GripVertical size={14} />
          </span>
        </Tooltip>
      )}

      <StarButton
        on={dailyTask.starred}
        onToggle={() => onToggleStar(dailyTask.id)}
      />

      <DoneCheckbox
        done={dailyTask.done}
        size="sm"
        onToggle={() => onToggleDone(dailyTask.id)}
      />

      {editing ? (
        <input
          // biome-ignore lint/a11y/noAutofocus: editing is user-initiated by clicking the rename action
          autoFocus
          spellCheck={spellCheck}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) commit();
            if (e.key === "Escape" && !e.nativeEvent.isComposing)
              setEditing(false);
          }}
          className="min-w-0 flex-1 rounded border border-primary-300 px-1 py-0.5 text-sm text-slate-800 focus:outline-none"
        />
      ) : (
        <button
          {...titleHover.triggerProps}
          type="button"
          onClick={() => onOpen(dailyTask.id)}
          className={[
            "min-w-0 flex-1 cursor-pointer truncate rounded px-1 py-0.5 text-left text-sm transition-colors duration-150 hover:underline",
            dailyTask.done
              ? "text-slate-400 line-through"
              : "text-slate-700 hover:text-slate-900",
          ].join(" ")}
        >
          {dailyTask.title}
        </button>
      )}
      {titleHover.popover}

      {!editing && dailyTaskHasContent(dailyTask) && (
        <Tooltip label="Has notes or comments">
          {/* Nudged a few px left so it doesn't sit right where the hover
              action overlay lands and look like it jumped. */}
          <FileText size={12} className="mr-1 shrink-0 text-slate-400" />
        </Tooltip>
      )}

      {!editing && (
        // Overlaid on the row's right edge so it claims no resting layout width
        // (otherwise an empty action gutter sits beside every title). The left
        // gradient fades a clipped title out from under the icons on hover.
        <span className="absolute top-1/2 right-1.5 flex -translate-y-1/2 items-center gap-0.5 rounded bg-linear-to-l from-slate-100 from-70% to-transparent pl-3 opacity-0 transition-opacity group-hover:opacity-100">
          <Tooltip label="Rename daily task">
            <button
              type="button"
              onClick={startEdit}
              className="grid size-5 cursor-pointer place-items-center rounded text-slate-400 hover:bg-slate-300/60 hover:text-slate-600"
            >
              <Pencil size={12} />
            </button>
          </Tooltip>
          <Tooltip label="Delete daily task">
            <button
              type="button"
              onClick={async () => {
                if (
                  await confirm({
                    title: `Delete "${dailyTask.title}"?`,
                    tone: "danger",
                  })
                )
                  onDelete(dailyTask.id);
              }}
              className="grid size-5 cursor-pointer place-items-center rounded text-slate-400 hover:bg-slate-300/60 hover:text-red-600"
            >
              <Trash2 size={12} />
            </button>
          </Tooltip>
        </span>
      )}
    </li>
  );
}

interface DailyTaskComposerProps {
  onCancel: () => void;
  onAdd: (text: string) => void;
}

// The registration popover: an empty textarea (one daily task per line). Saving
// *appends* the parsed titles. Escape / a backdrop click cancels; Cmd/Ctrl+Enter
// saves.
function DailyTaskComposer({ onCancel, onAdd }: DailyTaskComposerProps) {
  const spellCheck = useSpellCheck();
  const [draft, setDraft] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    textareaRef.current?.focus();
  }, []);

  return (
    <div
      className="animate-fade-in absolute inset-0 z-30 bg-slate-900/10"
      onClick={onCancel}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.nativeEvent.isComposing) onCancel();
      }}
      role="presentation"
    >
      <div
        className="animate-pop-in absolute top-10 right-2 left-2 rounded-lg border border-slate-200 bg-white p-2 shadow-lg"
        onClick={(e) => e.stopPropagation()}
        role="presentation"
      >
        <p className="mb-1.5 px-0.5 text-xs text-slate-400">
          One dailyTask per line. Leading <code>- </code> / <code>- [ ] </code>{" "}
          is ignored.
        </p>
        <textarea
          ref={textareaRef}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") onAdd(draft);
            if (e.key === "Escape" && !e.nativeEvent.isComposing) onCancel();
          }}
          spellCheck={spellCheck}
          rows={6}
          placeholder={"Standup\nDesign review\n…"}
          className="w-full resize-y rounded border border-slate-200 px-2 py-1.5 text-sm focus:border-primary-300 focus:outline-none"
        />
        <div className="mt-1.5 flex justify-end gap-1.5 text-xs">
          <button
            type="button"
            onClick={onCancel}
            className="flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 text-slate-500 hover:bg-slate-100"
          >
            <X size={13} /> Cancel
          </button>
          <button
            type="button"
            onClick={() => onAdd(draft)}
            className="flex cursor-pointer items-center gap-1 rounded-lg bg-primary-600 px-2.5 py-1 text-white hover:bg-primary-700"
          >
            <Check size={13} /> Add
          </button>
        </div>
      </div>
    </div>
  );
}

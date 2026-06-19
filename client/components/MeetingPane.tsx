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
import { meetingHasContent } from "../domain/meetingMarkdown";
import { parseMeetingLines } from "../domain/parseMeetings";
import type { MeetingItem } from "../domain/types";
import { useHoverPopover } from "./HoverCard";
import type { DragProps } from "./ItemRow";
import { StarButton } from "./StarButton";
import { Tooltip } from "./Tooltip";

interface Props {
  meetings: MeetingItem[];
  /** Open a meeting's notes page (`#/meeting/:id`). */
  onOpen: (id: string) => void;
  /** Append new meetings from the popover draft (parsed → titles). */
  onAddMeetings: (titles: string[]) => void;
  /** Toggle a meeting's manual completion flag. */
  onToggleDone: (id: string) => void;
  /** Toggle a meeting's importance (star). */
  onToggleStar: (id: string) => void;
  /** Rename a meeting in place. */
  onRename: (id: string, title: string) => void;
  /** Delete a meeting. */
  onDelete: (id: string) => void;
  /** Reorder meetings: move `dragId` into `targetId`'s slot. */
  onReorder: (dragId: string, targetId: string) => void;
  /** Pane width (px), driven by the draggable boundary on its left edge. */
  width: number;
  /**
   * A monotonically increasing counter; each bump opens the registration
   * popover. Driven by the "New meeting" shortcut (⌘⇧M) so App can pop it
   * without owning the popover's own open/close state.
   */
  openRegisterSignal?: number;
  // Keyboard cursor: the cursored meeting id.
  cursorId?: string | null;
  // Whether the meetings region is the active keyboard region — underlines the
  // header to mark the focused pane (mirrors the timeline / comments panes).
  active?: boolean;
}

// The right-pane Meetings list (day-scoped). A header with an add button that
// opens the registration popover (a multi-line textarea — one meeting per line,
// markers like `- ` / `- [ ] ` stripped — that *appends* new meetings), over a
// list of rows. Each row has a leading checkbox (manual completion), a title that
// opens its notes page, and hover-revealed rename / delete.
export function MeetingPane({
  meetings,
  onOpen,
  onAddMeetings,
  onToggleDone,
  onToggleStar,
  onRename,
  onDelete,
  onReorder,
  width,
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
      data-pane="meeting"
      style={{ width }}
      className="relative z-20 flex shrink-0 flex-col border-l border-slate-200 bg-slate-50"
    >
      <header
        className={`flex h-11 shrink-0 items-center justify-between border-b-2 px-3 transition-colors ${
          // Underline while this is the active keyboard region — the focused-pane
          // cue (transparent otherwise so the header height never shifts).
          active ? "border-primary-400" : "border-transparent"
        }`}
      >
        <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-400">
          Meetings
        </h2>
        <Tooltip label="Register meetings">
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="grid size-7 cursor-pointer place-items-center rounded-lg text-slate-400 hover:bg-slate-200 hover:text-slate-600"
          >
            <Plus size={16} />
          </button>
        </Tooltip>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {meetings.length === 0 ? (
          <div className="grid h-full place-items-center px-3 text-center text-slate-400">
            <p className="text-sm">No meetings today.</p>
          </div>
        ) : (
          <DndContext sensors={sensors} onDragEnd={onDragEnd}>
            <SortableContext
              items={meetings.map((m) => m.id)}
              strategy={verticalListSortingStrategy}
            >
              <ul className="space-y-0.5">
                {meetings.map((m) => (
                  <SortableMeetingRow
                    key={m.id}
                    meeting={m}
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
        <MeetingComposer
          onCancel={() => setAdding(false)}
          onAdd={(text) => {
            onAddMeetings(parseMeetingLines(text));
            setAdding(false);
          }}
        />
      )}
    </aside>
  );
}

interface MeetingRowProps {
  meeting: MeetingItem;
  onOpen: (id: string) => void;
  onToggleDone: (id: string) => void;
  onToggleStar: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
  // Keyboard cursor: draw the ring on the cursored row.
  isCursor?: boolean;
  // dnd-kit sortable wiring, supplied by SortableMeetingRow.
  drag?: DragProps;
}

// A single meeting row wired into dnd-kit sortable (mirrors ListView's
// SortableRow). Meetings are flat, so every row is draggable.
function SortableMeetingRow(props: MeetingRowProps) {
  const {
    setNodeRef,
    setActivatorNodeRef,
    attributes,
    listeners,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: props.meeting.id });

  return (
    <MeetingRow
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

// One meeting row: a leading completion checkbox, the title (click → notes
// page; the rename pencil swaps it for an inline input), and a hover delete.
function MeetingRow({
  meeting,
  onOpen,
  onToggleDone,
  onToggleStar,
  onRename,
  onDelete,
  isCursor,
  drag,
}: MeetingRowProps) {
  const spellCheck = useSpellCheck();
  const confirm = useConfirm();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(meeting.title);

  // Full-title popover, shown only when the row's title is actually clipped
  // (mirrors the ItemRow / HorizonRow titles).
  const titleHover = useHoverPopover(meeting.title, { whenTruncated: true });

  const startEdit = () => {
    setDraft(meeting.title);
    setEditing(true);
  };
  const commit = () => {
    const t = draft.trim();
    if (t && t !== meeting.title) onRename(meeting.id, t);
    setEditing(false);
  };

  return (
    <li
      ref={drag?.setNodeRef}
      style={drag?.style}
      data-meeting-cursor-id={meeting.id}
      className={[
        "group flex items-center gap-1.5 rounded px-1.5 py-1",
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
        on={meeting.starred}
        onToggle={() => onToggleStar(meeting.id)}
      />

      <Tooltip label={meeting.done ? "Mark as not done" : "Mark as done"}>
        <button
          type="button"
          onClick={() => onToggleDone(meeting.id)}
          className={[
            "grid size-4 shrink-0 cursor-pointer place-items-center rounded border-2 transition-colors duration-150 active:scale-90",
            meeting.done
              ? "border-primary-500 bg-primary-500 text-white"
              : "border-slate-300 hover:border-slate-400",
          ].join(" ")}
        >
          {meeting.done && (
            <Check size={11} strokeWidth={3} className="animate-check-pop" />
          )}
        </button>
      </Tooltip>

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
            if (e.key === "Escape") setEditing(false);
          }}
          className="min-w-0 flex-1 rounded border border-primary-300 px-1 py-0.5 text-sm text-slate-800 focus:outline-none"
        />
      ) : (
        <button
          {...titleHover.triggerProps}
          type="button"
          onClick={() => onOpen(meeting.id)}
          className={[
            "min-w-0 flex-1 cursor-pointer truncate rounded px-1 py-0.5 text-left text-sm transition-colors duration-150 hover:underline",
            meeting.done
              ? "text-slate-400 line-through"
              : "text-slate-700 hover:text-slate-900",
          ].join(" ")}
        >
          {meeting.title}
        </button>
      )}
      {titleHover.popover}

      {!editing && meetingHasContent(meeting) && (
        <Tooltip label="Has notes or comments">
          <FileText size={12} className="shrink-0 text-slate-400" />
        </Tooltip>
      )}

      {!editing && (
        <span className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
          <Tooltip label="Rename meeting">
            <button
              type="button"
              onClick={startEdit}
              className="grid size-5 cursor-pointer place-items-center rounded text-slate-400 hover:bg-slate-300/60 hover:text-slate-600"
            >
              <Pencil size={12} />
            </button>
          </Tooltip>
          <Tooltip label="Delete meeting">
            <button
              type="button"
              onClick={async () => {
                if (
                  await confirm({
                    title: `Delete "${meeting.title}"?`,
                    tone: "danger",
                  })
                )
                  onDelete(meeting.id);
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

interface MeetingComposerProps {
  onCancel: () => void;
  onAdd: (text: string) => void;
}

// The registration popover: an empty textarea (one meeting per line). Saving
// *appends* the parsed titles. Escape / a backdrop click cancels; Cmd/Ctrl+Enter
// saves.
function MeetingComposer({ onCancel, onAdd }: MeetingComposerProps) {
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
        if (e.key === "Escape") onCancel();
      }}
      role="presentation"
    >
      <div
        className="animate-pop-in absolute top-10 right-2 left-2 rounded-lg border border-slate-200 bg-white p-2 shadow-lg"
        onClick={(e) => e.stopPropagation()}
        role="presentation"
      >
        <p className="mb-1.5 px-0.5 text-xs text-slate-400">
          One meeting per line. Leading <code>- </code> / <code>- [ ] </code> is
          ignored.
        </p>
        <textarea
          ref={textareaRef}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") onAdd(draft);
            if (e.key === "Escape") onCancel();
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

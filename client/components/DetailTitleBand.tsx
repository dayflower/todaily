import {
  Archive,
  ChevronRight,
  Flag,
  ListTodo,
  Star,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { useCallback, useState } from "react";
import { useConfirm } from "../contexts/ConfirmContext";
import { useDayAnchor } from "../contexts/DayAnchorContext";
import { useSpellCheck } from "../contexts/SpellCheckContext";
import type { Horizon, ItemOps, NoteOps, TodoItem } from "../domain/types";
import { HORIZON_LABEL } from "../domain/types";
import { comboOf } from "../lib/composerKeys";
import { ageLabel, formatDate } from "../lib/visuals";
import { DoneCheckbox } from "./DoneCheckbox";
import { HorizonPicker } from "./HorizonPicker";
import { MarkdownEditor } from "./MarkdownEditor";
import { MatrixToggle } from "./MatrixToggle";
import { ParentPicker } from "./ParentPicker";
import { SizePill } from "./SizePill";
import { StarButton } from "./StarButton";
import { StatusPill } from "./StatusPill";
import { TagInput } from "./TagInput";
import { Tooltip } from "./Tooltip";

interface Props {
  item: TodoItem;
  parent: TodoItem | null;
  // Valid re-parent targets (top-level items, self excluded) for the picker.
  parentCandidates: TodoItem[];
  // False when the item has subitems of its own — it can't be nested then
  // (single-level sub-todos, SPEC#sub-todos), so the picker shows disabled.
  canNest: boolean;
  onOpen: (id: string) => void;
  /** Jump from the breadcrumb's root crumb to the board list this item lives on
   *  (its horizon, or the Archived view for a terminal-archived item). */
  onOpenHorizon: (h: Horizon) => void;
  // Delete returns to the board, so the band needs the back action.
  onBack: () => void;
  itemOps: ItemOps;
  noteOps: NoteOps;
  readOnly?: boolean;
}

// Fixed title band of the detail page: breadcrumb, star + title, tags, meta, the
// status/horizon/size/due controls, and the supplementary description. Owns the
// click-to-edit state for the title and due fields. Stays put while the body
// below scrolls.
export function DetailTitleBand({
  item,
  parent,
  parentCandidates,
  canNest,
  onOpen,
  onOpenHorizon,
  onBack,
  itemOps,
  noteOps,
  readOnly = false,
}: Props) {
  const dayAnchor = useDayAnchor();
  const spellCheck = useSpellCheck();
  const confirm = useConfirm();
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(item.title);
  // Free-text due date editing (SPEC#due) — same click-to-edit / commit-on-blur
  // pattern as the title; the store normalises a blank draft back to `null`.
  const [editingDue, setEditingDue] = useState(false);
  const [dueDraft, setDueDraft] = useState(item.due ?? "");

  const startEditTitle = () => {
    setTitleDraft(item.title);
    setEditingTitle(true);
  };
  const commitTitle = () => {
    const t = titleDraft.trim();
    if (t && t !== item.title) itemOps.onRename(item.id, t);
    setEditingTitle(false);
  };

  const startEditDue = () => {
    setDueDraft(item.due ?? "");
    setEditingDue(true);
  };
  const commitDue = () => {
    const next = dueDraft.trim();
    if (next !== (item.due ?? "")) itemOps.onChangeDue(item.id, next || null);
    setEditingDue(false);
  };
  const clearDue = () => {
    if (item.due) itemOps.onChangeDue(item.id, null);
    setDueDraft("");
    setEditingDue(false);
  };

  // Cmd/Ctrl+Enter finishes the description: blur it and move the caret down to
  // the Notes body (the natural next field). Plain Enter still inserts a
  // newline. Deferred to a microtask so the focus move doesn't run mid Lexical
  // command (mirrors Composer's ArrowUp exit). Stable identity keeps the
  // editor's EnterKeyPlugin from re-registering each render.
  const finishDescription = useCallback(
    (event: KeyboardEvent | null): boolean => {
      const combo = comboOf(event);
      if (combo !== "cmd" && combo !== "ctrl") return false; // → newline
      event?.preventDefault();
      const active = document.activeElement as HTMLElement | null;
      queueMicrotask(() => {
        active?.blur();
        document
          .querySelector<HTMLElement>(
            '[data-detail-notes] [contenteditable="true"]',
          )
          ?.focus();
      });
      return true;
    },
    [],
  );

  return (
    <div className="shrink-0 space-y-3 border-b border-slate-200 px-6 pt-5 pb-3">
      {readOnly && (
        <div className="flex items-center gap-2 rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-500">
          <Archive size={14} className="shrink-0" />
          Archived{" "}
          {item.archivedAt && (
            <span title={formatDate(item.archivedAt)}>
              {ageLabel(item.archivedAt, dayAnchor ?? undefined)}{" "}
            </span>
          )}
          — read-only. Restore it to edit again.
        </div>
      )}

      {/* Breadcrumb row, rooted in the board list this item lives on: the root
          crumb (its horizon, clickable to jump back there) › parent (when
          nested) › this item. The parent picker to set / change / clear the
          parent trails it (SPEC#sub-todos); editable items always show it so a
          top-level item can be nested too, with "No parent" as the detach
          (promote) action. */}
      <nav className="flex items-center gap-1 text-sm text-slate-400">
        <Tooltip label={`Go to ${HORIZON_LABEL[item.horizon]} list`}>
          <button
            type="button"
            onClick={() => onOpenHorizon(item.horizon)}
            className="flex shrink-0 cursor-pointer items-center text-slate-400 hover:text-slate-700"
          >
            <ListTodo size={14} />
          </button>
        </Tooltip>
        {parent && (
          <>
            <ChevronRight size={14} className="shrink-0" />
            <button
              type="button"
              onClick={() => onOpen(parent.id)}
              className="cursor-pointer truncate text-slate-500 hover:text-slate-700 hover:underline"
            >
              {parent.title}
            </button>
          </>
        )}
        <ChevronRight size={14} className="shrink-0" />
        <span className="truncate text-slate-400">{item.title}</span>
        {!readOnly && (
          <ParentPicker
            currentParent={parent}
            candidates={parentCandidates}
            onSelect={(parentId) => itemOps.onChangeParent(item.id, parentId)}
            disabled={!canNest}
            disabledReason="Items with subitems can't be nested (single-level subtasks)."
          />
        )}
      </nav>

      {/* Title row: star + title (left, single-line truncated) with the
          trash action right-aligned. */}
      <div className="flex items-center gap-3">
        {readOnly ? (
          <Star
            size={16}
            className={item.starred ? "text-amber-400" : "text-slate-200"}
            fill={item.starred ? "currentColor" : "none"}
          />
        ) : (
          <StarButton
            on={item.starred}
            onToggle={() => itemOps.onToggleStar(item.id)}
          />
        )}
        {/* checkbox: quick done toggle, mirroring ItemRow */}
        <DoneCheckbox
          done={item.status === "done"}
          dropped={item.status === "dropped"}
          readOnly={readOnly}
          onToggle={() => itemOps.onToggleDone(item.id)}
        />
        {editingTitle && !readOnly ? (
          <input
            // biome-ignore lint/a11y/noAutofocus: editing is user-initiated by clicking the title
            autoFocus
            spellCheck={spellCheck}
            value={titleDraft}
            onChange={(e) => setTitleDraft(e.target.value)}
            onBlur={commitTitle}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing)
                commitTitle();
              if (e.key === "Escape" && !e.nativeEvent.isComposing)
                setEditingTitle(false);
            }}
            className="flex-1 rounded border border-primary-300 px-1 text-2xl font-semibold text-slate-800 focus:outline-none"
          />
        ) : (
          <h1
            onClick={readOnly ? undefined : startEditTitle}
            title={readOnly ? item.title : "Click to rename"}
            className={[
              "flex-1 truncate rounded border border-transparent px-1 text-2xl font-semibold text-slate-800",
              readOnly ? "" : "cursor-text hover:border-slate-200",
            ].join(" ")}
          >
            {item.title}
          </h1>
        )}
        {/* No copy button (the board is the source of truth) — just delete,
            which removes the item and returns to the board. Hidden when the
            item is read-only (archived items use Restore instead). */}
        {!readOnly && (
          <Tooltip label="Delete item">
            <button
              type="button"
              onClick={async () => {
                if (
                  await confirm({
                    title: `Delete "${item.title}"?`,
                    tone: "danger",
                  })
                ) {
                  itemOps.onDelete(item.id);
                  onBack();
                }
              }}
              className="shrink-0 cursor-pointer rounded p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-red-600"
            >
              <Trash2 size={16} />
            </button>
          </Tooltip>
        )}
      </div>

      {/* tags */}
      <TagInput
        tags={item.tags}
        onAdd={(t) => itemOps.onAddTag(item.id, t)}
        onRemove={(t) => itemOps.onRemoveTag(item.id, t)}
        readOnly={readOnly}
        size="sm"
        className="flex flex-wrap items-center gap-2"
      />

      {/* controls */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2 text-xs text-slate-400">
          <span className="font-semibold">Status</span>
          <StatusPill
            status={item.status}
            readOnly={readOnly}
            onChange={(s) => itemOps.onChangeStatus(item.id, s)}
          />
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-400">
          <span className="font-semibold">Horizon</span>
          <HorizonPicker
            horizon={item.horizon}
            readOnly={readOnly}
            onChange={(h) => itemOps.onChangeHorizon(item.id, h)}
          />
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-400">
          <span className="font-semibold">Size</span>
          <SizePill
            size={item.size}
            readOnly={readOnly}
            onChange={(s) => itemOps.onChangeSize(item.id, s)}
          />
        </div>

        {/* Importance / urgency as proper labelled controls (SPEC#model),
            alongside Status/Horizon/Size. Editable surfaces show a faint-grey
            toggle at all times; archived items show a static icon. */}
        <div className="flex items-center gap-2 text-xs text-slate-400">
          <span className="font-semibold">Important</span>
          {readOnly ? (
            <Flag
              size={16}
              className={item.important ? "text-lime-500" : "text-slate-200"}
              fill={item.important ? "currentColor" : "none"}
            />
          ) : (
            <MatrixToggle
              on={item.important}
              onToggle={() => itemOps.onToggleImportant(item.id)}
              icon={Flag}
              onClass="text-lime-500"
              label={
                item.important ? "Important — click to clear" : "Mark important"
              }
            />
          )}
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-400">
          <span className="font-semibold">Urgent</span>
          {readOnly ? (
            <Zap
              size={16}
              className={item.urgent ? "text-amber-500" : "text-slate-200"}
              fill={item.urgent ? "currentColor" : "none"}
            />
          ) : (
            <MatrixToggle
              on={item.urgent}
              onToggle={() => itemOps.onToggleUrgent(item.id)}
              icon={Zap}
              onClass="text-amber-500"
              label={item.urgent ? "Urgent — click to clear" : "Mark urgent"}
            />
          )}
        </div>

        {/* Due: a free-text label (SPEC#due), not a structured date. Click to
            edit; an empty value clears it. Read-only items just show the text. */}
        <div className="flex items-center gap-2 text-xs text-slate-400">
          <span className="font-semibold">Due</span>
          {readOnly ? (
            <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500">
              {item.due || "—"}
            </span>
          ) : editingDue ? (
            <span className="relative inline-flex items-center">
              <input
                // biome-ignore lint/a11y/noAutofocus: editing is user-initiated by clicking the due chip
                autoFocus
                spellCheck={spellCheck}
                value={dueDraft}
                placeholder="e.g. next Fri"
                onChange={(e) => setDueDraft(e.target.value)}
                onBlur={commitDue}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing)
                    commitDue();
                  if (e.key === "Escape" && !e.nativeEvent.isComposing)
                    setEditingDue(false);
                }}
                className="w-32 rounded border border-primary-300 py-0.5 pr-6 pl-1.5 text-xs text-slate-700 focus:outline-none"
              />
              {dueDraft && (
                <button
                  type="button"
                  aria-label="Clear due"
                  // Keep focus on the input so its onBlur (commit) doesn't fire
                  // before the click clears the value.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={clearDue}
                  className="absolute right-1 flex items-center text-slate-400 transition-colors hover:text-slate-600"
                >
                  <X size={12} />
                </button>
              )}
            </span>
          ) : (
            <button
              type="button"
              onClick={startEditDue}
              className={[
                "cursor-text rounded px-2 py-0.5 text-xs font-medium transition-colors hover:bg-slate-100",
                item.due ? "text-slate-600" : "text-slate-400",
              ].join(" ")}
            >
              {item.due || "Add due…"}
            </button>
          )}
        </div>
      </div>

      {/* Description: supplementary info, borderless and muted — not a
          labelled section. Sits below the controls. A subtle hover background
          hints it's editable (Notes, being an obvious document body, doesn't
          need the cue). */}
      <MarkdownEditor
        key={`description-${item.id}`}
        value={item.description}
        editable={!readOnly}
        onChange={(md) => noteOps.onChangeDescription(item.id, md)}
        onEnter={finishDescription}
        placeholder="Add a description…"
        minHeight="1.25rem"
        maxHeight="4.5rem"
        bordered={false}
        padding={readOnly ? undefined : "px-2 py-1.5"}
        textClassName="text-sm text-slate-500"
        className={
          readOnly
            ? ""
            : "-mx-2 rounded border border-transparent transition-colors hover:bg-slate-50 focus-within:border-primary-300 focus-within:bg-white"
        }
      />

      {/* Created/Updated on its own muted line — the title band's last line. */}
      <div className="text-right text-xs text-slate-400">
        Created {formatDate(item.createdAt)} · Updated{" "}
        {formatDate(item.updatedAt)}
      </div>
    </div>
  );
}

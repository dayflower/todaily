import { ChevronRight } from "lucide-react";
import { useState } from "react";
import { useSpellCheck } from "../contexts/SpellCheckContext";
import type { ItemOps, TodoItem } from "../domain/types";
import { ItemRow } from "./ItemRow";
import { StatusPill } from "./StatusPill";

interface Props {
  item: TodoItem;
  subItems: TodoItem[];
  onAddSubitem: (parentId: string, text: string) => void;
  onPromote: (id: string) => void;
  onOpen: (id: string) => void;
  itemOps: ItemOps;
  readOnly?: boolean;
}

// Collapsible Subitems section of the detail page: a read-only text list for
// archived items, editable ItemRows otherwise, plus the inline add field.
export function DetailSubitems({
  item,
  subItems,
  onAddSubitem,
  onPromote,
  onOpen,
  itemOps,
  readOnly = false,
}: Props) {
  // Start expanded only when there are subitems; collapse by default otherwise.
  const [subitemsCollapsed, setSubitemsCollapsed] = useState(
    subItems.length === 0,
  );

  return (
    <section>
      <button
        type="button"
        onClick={() => setSubitemsCollapsed((c) => !c)}
        className="mb-1 flex items-center gap-1 text-xs font-semibold uppercase text-slate-400 transition-colors hover:text-slate-600"
      >
        <ChevronRight
          size={12}
          className={[
            "transition-transform",
            subitemsCollapsed ? "" : "rotate-90",
          ].join(" ")}
        />
        Subitems
        {subItems.length > 0 && (
          <span className="font-normal normal-case">({subItems.length})</span>
        )}
      </button>
      {subitemsCollapsed ? null : subItems.length === 0 ? (
        <p className="text-sm text-slate-400">None</p>
      ) : readOnly ? (
        <div className="space-y-0.5">
          {subItems.map((c) => (
            <div
              key={c.id}
              className="flex items-center gap-2 px-2 py-1.5 text-sm"
            >
              <StatusPill status={c.status} readOnly />
              <span
                className={
                  c.status === "done" || c.status === "dropped"
                    ? "text-slate-400 line-through"
                    : "text-slate-600"
                }
              >
                {c.title}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-0.5">
          {subItems.map((c) => (
            <ItemRow
              key={c.id}
              item={c}
              isChild={false}
              expandable={false}
              expanded={false}
              onToggleExpand={() => {}}
              // Flag a subitem scheduled on a different horizon than its
              // parent (SPEC#sub-todos), matching the board's nested-child pill.
              showHorizonPill={c.horizon !== item.horizon}
              onOpen={onOpen}
              onRename={itemOps.onRename}
              onToggleDone={itemOps.onToggleDone}
              onChangeStatus={itemOps.onChangeStatus}
              onChangeHorizon={itemOps.onChangeHorizon}
              onChangeSize={itemOps.onChangeSize}
              onToggleStar={itemOps.onToggleStar}
              onDelete={itemOps.onDelete}
              onPromote={onPromote}
            />
          ))}
        </div>
      )}
      {/* Inline add field — top-level items only: a subitem cannot have its
          own subitems (SPEC#sub-todos), and archived items are read-only. */}
      {!subitemsCollapsed && !readOnly && item.parentId == null && (
        <SubitemAdder parentId={item.id} onAdd={onAddSubitem} />
      )}
    </section>
  );
}

// Inline subitem add field at the foot of the Subitems list. A textarea so a
// `- [ ]` checklist can be pasted for bulk add, but it behaves like a one-liner:
// Enter sends, Shift+Enter inserts a newline (mirrors the Composer). The field
// is cleared and kept focused after each send for rapid entry.
function SubitemAdder({
  parentId,
  onAdd,
}: {
  parentId: string;
  onAdd: (parentId: string, text: string) => void;
}) {
  const spellCheck = useSpellCheck();
  const [draft, setDraft] = useState("");
  const commit = () => {
    const text = draft.trim();
    if (text) onAdd(parentId, text);
    setDraft("");
  };
  return (
    <textarea
      rows={1}
      spellCheck={spellCheck}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        // Skip while an IME composition is active so confirming a
        // Japanese/CJK conversion with Enter doesn't submit the subitem.
        if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
          e.preventDefault();
          commit();
        }
      }}
      placeholder="Add subitem…  (Shift+Enter for a checklist)"
      className="mt-1 w-full resize-none rounded border border-transparent px-2 py-1.5 text-sm text-slate-600 hover:border-slate-200 focus:border-primary-300 focus:outline-none"
    />
  );
}

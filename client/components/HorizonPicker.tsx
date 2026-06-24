import {
  HORIZON_LABEL,
  HORIZON_PICK_ORDER,
  type TodoItem,
} from "../domain/types";

interface Props {
  horizon: TodoItem["horizon"];
  /** Required unless `readOnly` — the picker has nothing to commit when read-only. */
  onChange?: (h: TodoItem["horizon"]) => void;
  /** Render a non-interactive chip (archived/read-only detail). */
  readOnly?: boolean;
}

// Four-segment horizon picker with a sliding white pill (mirrors the list/kanban
// toggle in BoardPane). Read-only items show a plain chip instead.
export function HorizonPicker({ horizon, onChange, readOnly = false }: Props) {
  if (readOnly) {
    return (
      <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500">
        {HORIZON_LABEL[horizon]}
      </span>
    );
  }
  const pickOrder = HORIZON_PICK_ORDER as TodoItem["horizon"][];
  const activeIndex = pickOrder.indexOf(horizon);
  return (
    <div className="relative grid grid-cols-4 rounded-lg bg-slate-100 p-0.5 text-xs">
      {/* A single white pill that slides between the four equal columns instead
          of the bg jumping per-button. Hidden when the item sits on a horizon
          outside the picker (e.g. archived). */}
      {activeIndex >= 0 && (
        <span
          aria-hidden
          className="absolute inset-y-0.5 left-0.5 w-[calc(25%-0.0625rem)] rounded-md bg-white shadow transition-transform duration-200 ease-out"
          style={{ transform: `translateX(${activeIndex * 100}%)` }}
        />
      )}
      {HORIZON_PICK_ORDER.map((h) => (
        <button
          key={h}
          type="button"
          onClick={() => onChange?.(h)}
          className={[
            "relative z-10 cursor-pointer rounded-md px-2 py-0.5 transition-colors duration-150",
            horizon === h ? "text-slate-700" : "text-slate-500",
          ].join(" ")}
        >
          {HORIZON_LABEL[h]}
        </button>
      ))}
    </div>
  );
}

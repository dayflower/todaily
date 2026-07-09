import {
  type ActiveHorizon,
  HORIZON_LABEL,
  HORIZON_PICK_ORDER,
  type TodoItem,
} from "../domain/types";
import { SlidingPillSelector } from "./SlidingPillSelector";

interface Props {
  horizon: TodoItem["horizon"];
  /** Required unless `readOnly` — the picker has nothing to commit when read-only. */
  onChange?: (h: TodoItem["horizon"]) => void;
  /** Render a non-interactive chip (archived/read-only detail). */
  readOnly?: boolean;
}

// Four-segment horizon picker built on the shared SlidingPillSelector (the same
// sliding white pill as the board's list/kanban toggle). Read-only items show a
// plain chip instead. An item on a horizon outside the picker (e.g. archived)
// passes `value={null}`, so the pill stays hidden.
export function HorizonPicker({ horizon, onChange, readOnly = false }: Props) {
  if (readOnly) {
    return (
      <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500">
        {HORIZON_LABEL[horizon]}
      </span>
    );
  }
  const pickable = (HORIZON_PICK_ORDER as ActiveHorizon[]).includes(
    horizon as ActiveHorizon,
  );
  return (
    <SlidingPillSelector
      options={HORIZON_PICK_ORDER.map((h) => ({
        value: h,
        label: HORIZON_LABEL[h],
      }))}
      value={pickable ? (horizon as ActiveHorizon) : null}
      onChange={(h) => onChange?.(h)}
    />
  );
}

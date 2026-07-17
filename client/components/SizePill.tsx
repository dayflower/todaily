import type { Size } from "../domain/types";
import { SIZE_LABEL } from "../lib/visuals";
import { MenuPill } from "./MenuPill";

interface Props {
  size: Size | null;
  /** Required unless `readOnly` — the menu has nothing to commit when read-only. */
  onChange?: (s: Size | null) => void;
  /** Render a non-interactive chip (archived/read-only detail). */
  readOnly?: boolean;
}

const NONE = "—";

// Always rendered (shows "—" when unset) so the pills to its right keep a
// stable position regardless of whether a size is assigned.
export function SizePill({ size, onChange, readOnly = false }: Props) {
  if (readOnly) {
    return (
      <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500">
        {size ? SIZE_LABEL[size] : "—"}
      </span>
    );
  }
  return (
    <MenuPill
      current={size ?? NONE}
      options={[
        { value: NONE, label: "—" },
        { value: "XS", label: "XS" },
        { value: "S", label: "S" },
        { value: "M", label: "M" },
        { value: "L", label: "L" },
        { value: "XL", label: "XL" },
        { value: "XXL", label: "XXL" },
      ]}
      onSelect={(v) => onChange?.(v === NONE ? null : (v as Size))}
      buttonClass="bg-slate-100 text-slate-500 hover:bg-slate-200"
      widthClass="w-10"
      title="Estimated size — click to change"
    />
  );
}

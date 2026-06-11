import type { Size } from "../domain/types";
import { MenuPill } from "./MenuPill";

interface Props {
  size: Size;
  onChange: (s: Size) => void;
}

const NONE = "—";

// Always rendered (shows "—" when unset) so the pills to its right keep a
// stable position regardless of whether a size is assigned.
export function SizePill({ size, onChange }: Props) {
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
      onSelect={(v) => onChange(v === NONE ? null : (v as Size))}
      buttonClass="bg-slate-100 text-slate-500 hover:bg-slate-200"
      widthClass="w-10"
      title="Estimated size — click to change"
    />
  );
}

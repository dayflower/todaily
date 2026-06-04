import { HORIZON_LABEL, HORIZON_ORDER, type Horizon } from "../mock/types";
import { MenuPill } from "./MenuPill";

interface Props {
  horizon: Horizon;
  onChange: (h: Horizon) => void;
  align?: "left" | "right";
}

// Inline horizon picker so items can be moved between Today/Week/Someday from the list.
export function HorizonPill({ horizon, onChange, align = "left" }: Props) {
  return (
    <MenuPill
      current={horizon}
      options={HORIZON_ORDER.map((h) => ({
        value: h,
        label: HORIZON_LABEL[h],
      }))}
      onSelect={(v) => onChange(v as Horizon)}
      buttonClass="bg-slate-100 text-slate-500 hover:bg-slate-200"
      widthClass="w-20"
      align={align}
    />
  );
}

import { STATUS_LABEL, STATUS_ORDER, type Status } from "../mock/types";
import { STATUS_STYLE } from "../mock/visuals";
import { MenuPill } from "./MenuPill";

interface Props {
  status: Status;
  onChange: (s: Status) => void;
}

// Logseq-style inline status marker with a uniform width so titles line up.
export function StatusPill({ status, onChange }: Props) {
  return (
    <MenuPill
      current={status}
      options={STATUS_ORDER.map((s) => ({
        value: s,
        label: STATUS_LABEL[s],
        dot: STATUS_STYLE[s].dot,
      }))}
      onSelect={(v) => onChange(v as Status)}
      buttonClass={STATUS_STYLE[status].chip}
      widthClass="w-20"
    />
  );
}

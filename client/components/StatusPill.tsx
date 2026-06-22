import { STATUS_LABEL, STATUS_ORDER, type Status } from "../domain/types";
import { STATUS_STYLE } from "../lib/visuals";
import { MenuPill } from "./MenuPill";

interface Props {
  status: Status;
  /** Required unless `readOnly` — the menu has nothing to commit when read-only. */
  onChange?: (s: Status) => void;
  /** Show only a colored dot instead of the labeled pill (compact rows). */
  dotOnly?: boolean;
  /** Keyboard open trigger: forwarded to the MenuPill so
   * `s` on the cursor row opens the status menu for roving. */
  openSignal?: number;
  /** Render a non-interactive chip (archived/read-only detail and subitems). */
  readOnly?: boolean;
}

// Logseq-style inline status marker with a uniform width so titles line up.
export function StatusPill({
  status,
  onChange,
  dotOnly = false,
  openSignal,
  readOnly = false,
}: Props) {
  if (readOnly) {
    return (
      <span
        className={[
          "rounded px-2 py-0.5 text-xs font-medium",
          STATUS_STYLE[status].chip,
        ].join(" ")}
      >
        {STATUS_LABEL[status]}
      </span>
    );
  }
  return (
    <MenuPill
      current={status}
      options={STATUS_ORDER.map((s) => ({
        value: s,
        label: STATUS_LABEL[s],
        dot: STATUS_STYLE[s].dot,
      }))}
      onSelect={(v) => onChange?.(v as Status)}
      buttonClass={STATUS_STYLE[status].chip}
      widthClass="w-20"
      dotOnly={dotOnly}
      title={`Status: ${STATUS_LABEL[status]} — click to change`}
      openSignal={openSignal}
    />
  );
}

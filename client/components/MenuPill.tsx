import { useEffect, useRef } from "react";
import { AnchoredMenu, MenuItemButton } from "./AnchoredMenu";
import { Tooltip } from "./Tooltip";
import { useAnchoredMenu } from "./useAnchoredMenu";
import { useRovingList } from "./useRovingList";
import { useSignalOpen } from "./useSignalOpen";

export interface PillOption {
  value: string;
  label: string;
  dot?: string;
}

interface Props {
  current: string;
  options: PillOption[];
  onSelect: (value: string) => void;
  /** Tailwind classes for the closed pill button (background/text color). */
  buttonClass: string;
  /** Fixed width so pills line up regardless of label length. */
  widthClass?: string;
  align?: "left" | "right";
  /** Render the trigger as a bare colored dot (from the current option's
   * `dot`) instead of a labeled pill — for space-constrained rows. */
  dotOnly?: boolean;
  /** Hover tooltip for the trigger. Defaults to the current option's label. */
  title?: string;
  /**
   * Keyboard open trigger: a monotonically bumped counter
   * that opens the menu and moves focus into it for roving (↑↓ select / Enter
   * confirm / Esc cancel), so `s` on the cursor row can open the status menu
   * without a click. `0`/undefined never opens; each new value re-opens.
   */
  openSignal?: number;
}

// A small click-to-open picker rendered as a pill. Used for both status and
// horizon so they share look and behavior. When opened from the keyboard
// (`openSignal`) it becomes a roving menu: focus moves into it and ↑↓ / Enter /
// Esc drive selection.
export function MenuPill({
  current,
  options,
  onSelect,
  buttonClass,
  widthClass = "",
  align = "left",
  dotOnly = false,
  title,
  openSignal,
}: Props) {
  const menu = useAnchoredMenu(align);
  const { open, setOpen, pos, triggerRef, menuRef } = menu;

  const currentOption = options.find((o) => o.value === current);
  const currentLabel = currentOption?.label ?? current;

  // Roving-menu state: the highlighted option index (set to the current value
  // when the menu opens from the keyboard); `pendingFocus` defers focusing the
  // menu until it has mounted + positioned.
  const { highlight, setHighlight, onKeyDown } = useRovingList({
    count: options.length,
    onConfirm: (i) => {
      const o = options[i];
      if (o) {
        onSelect(o.value);
        setOpen(false);
      }
    },
    onCancel: () => setOpen(false),
  });
  const pendingFocus = useRef(false);

  // A bumped counter opens the menu from the keyboard and flags it to take
  // focus.
  useSignalOpen(openSignal, () => {
    pendingFocus.current = true;
    setOpen(true);
  });

  // Once a keyboard-opened menu is mounted (open + placed), focus it and put the
  // highlight on the current value so ↑↓ roves from there.
  useEffect(() => {
    if (open && pos && pendingFocus.current) {
      pendingFocus.current = false;
      setHighlight(
        Math.max(
          0,
          options.findIndex((o) => o.value === current),
        ),
      );
      menuRef.current?.focus({ preventScroll: true });
    }
  }, [open, pos, options, current, menuRef, setHighlight]);

  return (
    <div className="shrink-0" onClick={(e) => e.stopPropagation()}>
      {dotOnly ? (
        <Tooltip label={title ?? currentLabel}>
          <button
            ref={triggerRef}
            type="button"
            onClick={() => setOpen((o) => !o)}
            className="grid size-5 cursor-pointer place-items-center"
          >
            <span
              className={`size-2.5 rounded-full ${currentOption?.dot ?? "bg-slate-300"}`}
            />
          </button>
        </Tooltip>
      ) : (
        <Tooltip label={title ?? currentLabel}>
          <button
            ref={triggerRef}
            type="button"
            onClick={() => setOpen((o) => !o)}
            className={`block cursor-pointer rounded px-2 py-0.5 text-center text-xs font-medium ${widthClass} ${buttonClass}`}
          >
            {currentLabel}
          </button>
        </Tooltip>
      )}

      <AnchoredMenu menu={menu} widthClass="w-28" roving onKeyDown={onKeyDown}>
        {options.map((o, i) => (
          <MenuItemButton
            key={o.value}
            onMouseMove={() => setHighlight(i)}
            onClick={() => {
              onSelect(o.value);
              setOpen(false);
            }}
            highlighted={i === highlight}
            current={o.value === current}
          >
            {o.dot && <span className={`size-2 rounded-full ${o.dot}`} />}
            {o.label}
          </MenuItemButton>
        ))}
      </AnchoredMenu>
    </div>
  );
}

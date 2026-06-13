import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Tooltip } from "./Tooltip";
import { useAnchoredMenu } from "./useAnchoredMenu";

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
   * Keyboard open trigger (PLAN-KEYBOARD Phase B): a monotonically bumped counter
   * that opens the menu and moves focus into it for roving (↑↓ select / Enter
   * confirm / Esc cancel), so `s` on the cursor row can open the status menu
   * without a click. `0`/undefined never opens; each new value re-opens.
   */
  openSignal?: number;
}

// A small click-to-open picker rendered as a pill. Used for both status and
// horizon so they share look and behavior. When opened from the keyboard
// (`openSignal`) it becomes a roving menu: focus moves into it and ↑↓ / Enter /
// Esc drive selection (PLAN-KEYBOARD Phase B).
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
  const { open, setOpen, pos, triggerRef, menuRef, menuStyle } =
    useAnchoredMenu(align);

  const currentOption = options.find((o) => o.value === current);
  const currentLabel = currentOption?.label ?? current;

  // Roving-menu state (PLAN-KEYBOARD Phase B): the highlighted option index. Set
  // to the current value when the menu opens from the keyboard; `pendingFocus`
  // defers focusing the menu until it has mounted + positioned.
  const [highlight, setHighlight] = useState(0);
  const pendingFocus = useRef(false);

  // Edge-detect the open signal: a bumped counter opens the menu from the
  // keyboard and flags it to take focus.
  const lastSignal = useRef(openSignal);
  useEffect(() => {
    if (openSignal !== lastSignal.current) {
      lastSignal.current = openSignal;
      if (openSignal && openSignal > 0) {
        pendingFocus.current = true;
        setOpen(true);
      }
    }
  }, [openSignal, setOpen]);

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
  }, [open, pos, options, current, menuRef]);

  const onMenuKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const n = options.length;
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setHighlight((h) => (h + 1) % n);
        break;
      case "ArrowUp":
        e.preventDefault();
        setHighlight((h) => (h - 1 + n) % n);
        break;
      case "Home":
        e.preventDefault();
        setHighlight(0);
        break;
      case "End":
        e.preventDefault();
        setHighlight(n - 1);
        break;
      case "Enter": {
        e.preventDefault();
        const o = options[highlight];
        if (o) {
          onSelect(o.value);
          setOpen(false);
        }
        break;
      }
      case "Escape":
        e.preventDefault();
        setOpen(false);
        break;
      case "Tab":
        // Trap focus inside the menu (PLAN-KEYBOARD §5.4 is Phase D, but a roving
        // menu must not tab away mid-selection).
        e.preventDefault();
        break;
    }
  };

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

      {open &&
        pos &&
        createPortal(
          <div
            ref={menuRef}
            style={menuStyle}
            // Focusable so a keyboard open can rove it; closing on blur handles
            // the case where another menu steals focus (e.g. opening `v` while a
            // status menu is up).
            tabIndex={-1}
            onKeyDown={onMenuKeyDown}
            onBlur={(e) => {
              if (!menuRef.current?.contains(e.relatedTarget as Node | null))
                setOpen(false);
            }}
            className="animate-pop-in z-50 w-28 rounded-lg border border-slate-200 bg-white py-1 shadow-lg focus:outline-none"
            onClick={(e) => e.stopPropagation()}
          >
            {options.map((o, i) => (
              <button
                key={o.value}
                type="button"
                onMouseMove={() => setHighlight(i)}
                onClick={() => {
                  onSelect(o.value);
                  setOpen(false);
                }}
                className={[
                  "flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left text-sm",
                  i === highlight ? "bg-slate-100" : "hover:bg-slate-50",
                  o.value === current
                    ? "font-semibold text-slate-800"
                    : "text-slate-600",
                ].join(" ")}
              >
                {o.dot && <span className={`size-2 rounded-full ${o.dot}`} />}
                {o.label}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}

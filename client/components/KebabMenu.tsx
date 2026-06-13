import { ChevronRight, type LucideIcon, MoreVertical } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Tooltip } from "./Tooltip";
import { useAnchoredMenu } from "./useAnchoredMenu";

export type KebabItem =
  | {
      kind: "action";
      label: string;
      onSelect: () => void;
      icon?: LucideIcon;
      danger?: boolean;
    }
  | {
      kind: "submenu";
      label: string;
      current: string;
      options: { value: string; label: string }[];
      onSelect: (value: string) => void;
      icon?: LucideIcon;
    };

interface Props {
  items: KebabItem[];
  align?: "left" | "right";
  /**
   * Keyboard open trigger (PLAN-KEYBOARD Phase B): a monotonically bumped counter
   * that opens the menu straight into its first submenu (the horizon submenu) in
   * roving mode — focus moves into it and ↑↓ / Enter / Esc drive selection — so
   * `v` on the cursor row opens the horizon menu without a click. `0`/undefined
   * never opens; each new value re-opens.
   */
  openSubmenuSignal?: number;
}

// A small click-to-open overflow (kebab) menu. Items are either flat actions or
// submenus that fly out to the side on hover. The menu is rendered through a
// portal and positioned `fixed` from the trigger's rect (via useAnchoredMenu),
// so it escapes the `overflow` clipping of any scroll container it lives in (the
// board body, the log) — otherwise the side-flying submenu gets cropped.
export function KebabMenu({
  items,
  align = "right",
  openSubmenuSignal,
}: Props) {
  const { open, setOpen, pos, triggerRef, menuRef, menuStyle } =
    useAnchoredMenu(align);
  const [openSub, setOpenSub] = useState<number | null>(null);
  // Keyboard roving (PLAN-KEYBOARD Phase B): `kbMode` marks a submenu opened from
  // the keyboard (`v`) so it takes focus and ↑↓ / Enter / Esc drive it;
  // `subHighlight` is the highlighted option; `pendingFocus` defers focusing the
  // submenu until it has mounted + positioned.
  const [kbMode, setKbMode] = useState(false);
  const [subHighlight, setSubHighlight] = useState(0);
  const pendingFocus = useRef(false);
  const subMenuRef = useRef<HTMLDivElement>(null);

  // Collapse any open submenu (and leave keyboard mode) whenever the menu closes
  // (the hook owns `open`).
  useEffect(() => {
    if (!open) {
      setOpenSub(null);
      setKbMode(false);
    }
  }, [open]);

  // Index of the first submenu (the horizon submenu) — the target for `v`.
  const subIndex = items.findIndex((it) => it.kind === "submenu");

  // Edge-detect the keyboard open signal: a bumped counter opens the menu into
  // its submenu in roving mode, highlighting the current value.
  const lastSignal = useRef(openSubmenuSignal);
  useEffect(() => {
    if (openSubmenuSignal !== lastSignal.current) {
      lastSignal.current = openSubmenuSignal;
      if (openSubmenuSignal && openSubmenuSignal > 0 && subIndex >= 0) {
        const sub = items[subIndex];
        pendingFocus.current = true;
        setOpen(true);
        setOpenSub(subIndex);
        setKbMode(true);
        if (sub.kind === "submenu") {
          setSubHighlight(
            Math.max(
              0,
              sub.options.findIndex((o) => o.value === sub.current),
            ),
          );
        }
      }
    }
  }, [openSubmenuSignal, subIndex, items, setOpen]);

  // Once the keyboard-opened submenu is mounted (open + placed), move focus into
  // it so ↑↓ / Enter / Esc rove from there.
  useEffect(() => {
    if (open && pos && kbMode && openSub != null && pendingFocus.current) {
      pendingFocus.current = false;
      subMenuRef.current?.focus({ preventScroll: true });
    }
  }, [open, pos, kbMode, openSub]);

  const close = () => {
    setOpen(false);
    setOpenSub(null);
    setKbMode(false);
  };

  return (
    <div className="shrink-0" onClick={(e) => e.stopPropagation()}>
      <Tooltip label="More actions">
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="cursor-pointer text-slate-300 hover:text-slate-600"
        >
          <MoreVertical size={16} />
        </button>
      </Tooltip>

      {open &&
        pos &&
        createPortal(
          <div
            ref={menuRef}
            style={menuStyle}
            className="animate-pop-in z-50 w-36 rounded-lg border border-slate-200 bg-white py-1 shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            {items.map((item, i) =>
              item.kind === "action" ? (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => {
                    item.onSelect();
                    close();
                  }}
                  className={[
                    "flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left text-sm",
                    item.danger
                      ? "text-red-600 hover:bg-red-50"
                      : "text-slate-600 hover:bg-slate-50",
                  ].join(" ")}
                >
                  {item.icon && <item.icon size={14} className="shrink-0" />}
                  {item.label}
                </button>
              ) : (
                <div
                  key={item.label}
                  className="relative"
                  onMouseEnter={() => setOpenSub(i)}
                  onMouseLeave={() => setOpenSub(null)}
                >
                  <button
                    type="button"
                    className="flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-1.5 text-left text-sm text-slate-600 hover:bg-slate-50"
                  >
                    <span className="flex items-center gap-2">
                      {item.icon && (
                        <item.icon size={14} className="shrink-0" />
                      )}
                      {item.label}
                    </span>
                    <ChevronRight size={14} className="text-slate-400" />
                  </button>

                  {openSub === i && (
                    <div
                      // In keyboard mode the submenu is focusable + roving; closing
                      // on blur handles focus being stolen by another menu.
                      ref={kbMode ? subMenuRef : undefined}
                      tabIndex={kbMode ? -1 : undefined}
                      onKeyDown={
                        kbMode
                          ? (e) => {
                              const n = item.options.length;
                              switch (e.key) {
                                case "ArrowDown":
                                  e.preventDefault();
                                  setSubHighlight((h) => (h + 1) % n);
                                  break;
                                case "ArrowUp":
                                  e.preventDefault();
                                  setSubHighlight((h) => (h - 1 + n) % n);
                                  break;
                                case "Home":
                                  e.preventDefault();
                                  setSubHighlight(0);
                                  break;
                                case "End":
                                  e.preventDefault();
                                  setSubHighlight(n - 1);
                                  break;
                                case "Enter": {
                                  e.preventDefault();
                                  const o = item.options[subHighlight];
                                  if (o) {
                                    item.onSelect(o.value);
                                    close();
                                  }
                                  break;
                                }
                                case "Escape":
                                  e.preventDefault();
                                  close();
                                  break;
                                case "Tab":
                                  e.preventDefault();
                                  break;
                              }
                            }
                          : undefined
                      }
                      onBlur={
                        kbMode
                          ? (e) => {
                              if (
                                !subMenuRef.current?.contains(
                                  e.relatedTarget as Node | null,
                                )
                              )
                                close();
                            }
                          : undefined
                      }
                      className="animate-pop-in absolute top-0 right-full w-28 rounded-lg border border-slate-200 bg-white py-1 shadow-lg focus:outline-none"
                    >
                      {item.options.map((o, oi) => (
                        <button
                          key={o.value}
                          type="button"
                          onMouseMove={
                            kbMode ? () => setSubHighlight(oi) : undefined
                          }
                          onClick={() => {
                            item.onSelect(o.value);
                            close();
                          }}
                          className={[
                            "flex w-full cursor-pointer items-center px-3 py-1.5 text-left text-sm",
                            kbMode && oi === subHighlight
                              ? "bg-slate-100"
                              : "hover:bg-slate-50",
                            o.value === item.current
                              ? "font-semibold text-slate-800"
                              : "text-slate-600",
                          ].join(" ")}
                        >
                          {o.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ),
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}

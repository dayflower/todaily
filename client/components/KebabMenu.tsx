import { ChevronRight, type LucideIcon, MoreVertical } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AnchoredMenu, MenuItemButton } from "./AnchoredMenu";
import { Tooltip } from "./Tooltip";
import { useAnchoredMenu } from "./useAnchoredMenu";
import { useRovingList } from "./useRovingList";
import { useSignalOpen } from "./useSignalOpen";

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
   * Keyboard open trigger: a monotonically bumped counter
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
  const menu = useAnchoredMenu(align);
  const { open, setOpen, pos, triggerRef } = menu;
  const [openSub, setOpenSub] = useState<number | null>(null);
  // Keyboard roving: `kbMode` marks a submenu opened from
  // the keyboard (`v`) so it takes focus and ↑↓ / Enter / Esc drive it;
  // `pendingFocus` defers focusing the submenu until it has mounted +
  // positioned.
  const [kbMode, setKbMode] = useState(false);
  const pendingFocus = useRef(false);
  const subMenuRef = useRef<HTMLDivElement>(null);

  const close = () => {
    setOpen(false);
    setOpenSub(null);
    setKbMode(false);
  };

  // The open submenu's options — the rows the keyboard roving moves over.
  const openItem = openSub != null ? items[openSub] : undefined;
  const subOptions = openItem?.kind === "submenu" ? openItem.options : [];
  const {
    highlight: subHighlight,
    setHighlight: setSubHighlight,
    onKeyDown: onSubKeyDown,
  } = useRovingList({
    count: subOptions.length,
    onConfirm: (i) => {
      const o = subOptions[i];
      if (o && openItem?.kind === "submenu") {
        openItem.onSelect(o.value);
        close();
      }
    },
    onCancel: close,
  });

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

  // A bumped counter opens the menu into its submenu in roving mode,
  // highlighting the current value.
  useSignalOpen(openSubmenuSignal, () => {
    if (subIndex < 0) return;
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
  });

  // Once the keyboard-opened submenu is mounted (open + placed), move focus into
  // it so ↑↓ / Enter / Esc rove from there.
  useEffect(() => {
    if (open && pos && kbMode && openSub != null && pendingFocus.current) {
      pendingFocus.current = false;
      subMenuRef.current?.focus({ preventScroll: true });
    }
  }, [open, pos, kbMode, openSub]);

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

      <AnchoredMenu menu={menu} widthClass="w-36">
        {items.map((item, i) =>
          item.kind === "action" ? (
            <MenuItemButton
              key={item.label}
              onClick={() => {
                item.onSelect();
                close();
              }}
              danger={item.danger}
            >
              {item.icon && <item.icon size={14} className="shrink-0" />}
              {item.label}
            </MenuItemButton>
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
                  {item.icon && <item.icon size={14} className="shrink-0" />}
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
                  onKeyDown={kbMode ? onSubKeyDown : undefined}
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
                    <MenuItemButton
                      key={o.value}
                      onMouseMove={
                        kbMode ? () => setSubHighlight(oi) : undefined
                      }
                      onClick={() => {
                        item.onSelect(o.value);
                        close();
                      }}
                      highlighted={kbMode && oi === subHighlight}
                      current={o.value === item.current}
                    >
                      {o.label}
                    </MenuItemButton>
                  ))}
                </div>
              )}
            </div>
          ),
        )}
      </AnchoredMenu>
    </div>
  );
}

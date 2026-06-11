import { ChevronRight, type LucideIcon, MoreVertical } from "lucide-react";
import { useEffect, useState } from "react";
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
}

// A small click-to-open overflow (kebab) menu. Items are either flat actions or
// submenus that fly out to the side on hover. The menu is rendered through a
// portal and positioned `fixed` from the trigger's rect (via useAnchoredMenu),
// so it escapes the `overflow` clipping of any scroll container it lives in (the
// board body, the log) — otherwise the side-flying submenu gets cropped.
export function KebabMenu({ items, align = "right" }: Props) {
  const { open, setOpen, pos, triggerRef, menuRef, menuStyle } =
    useAnchoredMenu(align);
  const [openSub, setOpenSub] = useState<number | null>(null);

  // Collapse any open submenu whenever the menu closes (the hook owns `open`).
  useEffect(() => {
    if (!open) setOpenSub(null);
  }, [open]);

  const close = () => {
    setOpen(false);
    setOpenSub(null);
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
                    <div className="animate-pop-in absolute top-0 right-full mr-1 w-28 rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
                      {item.options.map((o) => (
                        <button
                          key={o.value}
                          type="button"
                          onClick={() => {
                            item.onSelect(o.value);
                            close();
                          }}
                          className={[
                            "flex w-full cursor-pointer items-center px-3 py-1.5 text-left text-sm hover:bg-slate-50",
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

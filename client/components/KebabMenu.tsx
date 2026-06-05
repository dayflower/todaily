import { ChevronRight, type LucideIcon, MoreVertical } from "lucide-react";
import { useEffect, useRef, useState } from "react";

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
// submenus that fly out to the side on hover. Mirrors MenuPill's open/close and
// click-outside behavior.
export function KebabMenu({ items, align = "right" }: Props) {
  const [open, setOpen] = useState(false);
  const [openSub, setOpenSub] = useState<number | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
        setOpenSub(null);
      }
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const close = () => {
    setOpen(false);
    setOpenSub(null);
  };

  return (
    <div
      ref={ref}
      className="relative shrink-0"
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="cursor-pointer text-slate-300 hover:text-slate-600"
        aria-label="more actions"
      >
        <MoreVertical size={16} />
      </button>

      {open && (
        <div
          className={[
            "absolute top-full z-20 mt-1 w-36 rounded-lg border border-slate-200 bg-white py-1 shadow-lg",
            align === "right" ? "right-0" : "left-0",
          ].join(" ")}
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
                    {item.icon && <item.icon size={14} className="shrink-0" />}
                    {item.label}
                  </span>
                  <ChevronRight size={14} className="text-slate-400" />
                </button>

                {openSub === i && (
                  <div className="absolute top-0 right-full mr-1 w-28 rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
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
        </div>
      )}
    </div>
  );
}

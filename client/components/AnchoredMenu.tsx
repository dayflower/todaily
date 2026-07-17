import type { KeyboardEventHandler, MouseEventHandler, ReactNode } from "react";
import { createPortal } from "react-dom";
import type { useAnchoredMenu } from "./useAnchoredMenu";

interface AnchoredMenuProps {
  /** The owning `useAnchoredMenu` result — open/pos/menuRef/menuStyle/setOpen. */
  menu: ReturnType<typeof useAnchoredMenu>;
  /** Fixed Tailwind width class (menus are fixed-width so labels don't reflow). */
  widthClass: string;
  /** Focusable roving shell: tabIndex -1 so a keyboard open can focus + rove it,
   * and closing on blur handles another menu stealing focus (e.g. opening `v`
   * while a status menu is up). */
  roving?: boolean;
  onKeyDown?: KeyboardEventHandler<HTMLDivElement>;
  children: ReactNode;
}

// The portaled dropdown shell shared by every click-to-open menu (MenuPill,
// KebabMenu, ParentPicker, StatusFilterMenu): rendered through a portal and
// positioned `fixed` from the trigger's rect (via useAnchoredMenu) so it
// escapes the `overflow` clipping of any scroll container it lives in — the
// board body, the log — which would otherwise crop the dropdown. Renders
// nothing until the menu is open *and* placed.
export function AnchoredMenu({
  menu,
  widthClass,
  roving = false,
  onKeyDown,
  children,
}: AnchoredMenuProps) {
  const { open, setOpen, pos, menuRef, menuStyle } = menu;
  if (!open || !pos) return null;
  return createPortal(
    <div
      ref={menuRef}
      style={menuStyle}
      tabIndex={roving ? -1 : undefined}
      onKeyDown={onKeyDown}
      onBlur={
        roving
          ? (e) => {
              if (!menuRef.current?.contains(e.relatedTarget as Node | null))
                setOpen(false);
            }
          : undefined
      }
      className={`animate-pop-in z-50 ${widthClass} rounded-lg border border-slate-200 bg-white py-1 shadow-lg focus:outline-none`}
      onClick={(e) => e.stopPropagation()}
    >
      {children}
    </div>,
    document.body,
  );
}

interface MenuItemButtonProps {
  onClick: () => void;
  /** Roving highlight — highlighted rows show the hover tint persistently;
   * un-highlighted rows fall back to plain hover. */
  highlighted?: boolean;
  /** Render as the current selection (bold). */
  current?: boolean;
  /** Destructive action styling (red text + red hover). */
  danger?: boolean;
  /** Extra classes (e.g. the ParentPicker's italic detach row). */
  className?: string;
  onMouseMove?: MouseEventHandler<HTMLButtonElement>;
  onMouseDown?: MouseEventHandler<HTMLButtonElement>;
  children: ReactNode;
}

// One row inside an AnchoredMenu (or the KebabMenu flyout): the shared item
// look — full-width, left-aligned, hover/highlight tint, bold-when-current —
// with the state expressed as flags instead of six hand-built class strings.
export function MenuItemButton({
  onClick,
  highlighted = false,
  current = false,
  danger = false,
  className = "",
  onMouseMove,
  onMouseDown,
  children,
}: MenuItemButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      onMouseMove={onMouseMove}
      onMouseDown={onMouseDown}
      className={[
        "flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left text-sm",
        highlighted
          ? "bg-slate-100"
          : danger
            ? "hover:bg-red-50"
            : "hover:bg-slate-50",
        danger
          ? "text-red-600"
          : current
            ? "font-semibold text-slate-800"
            : "text-slate-600",
        className,
      ].join(" ")}
    >
      {children}
    </button>
  );
}

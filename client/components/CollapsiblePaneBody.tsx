import type { ReactNode } from "react";

interface Props {
  collapsed: boolean;
  /** Extra classes for the outer grid wrapper (e.g. bg-white, fill/shrink sizing). */
  className?: string;
  /** data-pane on the outer grid (Timeline tags its grid "sub"; Comments tags its <section>). */
  dataPane?: string;
  /** The pane's own flex column: scroll region + pinned composer. */
  children: ReactNode;
}

// The collapse-animation envelope shared by the Sub panes (Timeline / Comments):
// an outer grid row that animates 0fr↔1fr and an inner overflow-hidden/inert layer,
// so the pane slides open/shut while its content stays mounted (and drops out of
// tab order + pointer interaction while closed). Each pane supplies its own inner
// flex column, scroll region, and pinned composer as `children`.
export function CollapsiblePaneBody({
  collapsed,
  className = "",
  dataPane,
  children,
}: Props) {
  return (
    <div
      data-pane={dataPane}
      className={`grid transition-[grid-template-rows] duration-200 ease-out ${
        collapsed ? "grid-rows-[0fr]" : "grid-rows-[1fr]"
      } ${className}`}
    >
      <div
        inert={collapsed || undefined}
        className={`min-h-0 overflow-hidden transition-opacity duration-200 ${
          collapsed ? "opacity-0" : "opacity-100"
        }`}
      >
        {children}
      </div>
    </div>
  );
}

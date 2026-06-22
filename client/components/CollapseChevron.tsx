import { ChevronDown } from "lucide-react";

// The single rotating chevron shared by the collapsible Sub panes (Timeline /
// Comments): one glyph that rotates between down (open) and right (-90°, closed)
// so the toggle animates instead of swapping icons.
export function CollapseChevron({ collapsed }: { collapsed: boolean }) {
  return (
    <ChevronDown
      size={14}
      className={`shrink-0 transition-transform duration-200 ${collapsed ? "-rotate-90" : ""}`}
    />
  );
}

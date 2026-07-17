import { type ReactNode, type RefCallback, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import type { TodoItem } from "../domain/types";
import { detailFirstLine, STATUS_STYLE } from "../lib/visuals";
import { MarkdownEditor } from "./MarkdownEditor";
import { type HoverAnchor, useHoverAnchor } from "./useHoverAnchor";

// Roughly Tailwind's max-w-xs (20rem) — used to keep the popover on screen.
const POPOVER_MAX = 320;
const GAP = 4;
const EDGE = 8;
// Hover-intent delay before the popover appears (ms).
const OPEN_DELAY = 400;

interface Options {
  // Only reveal when the trigger element's text is actually clipped
  // (scrollWidth > clientWidth). Used for truncated titles.
  whenTruncated?: boolean;
}

interface HoverProps {
  // A callback ref (not a RefObject) so it assigns onto any host element's
  // typed `ref` regardless of tag (button / span / …).
  ref: RefCallback<HTMLElement>;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
}

// A small, library-free hover popover. Attach `triggerProps` to any element
// (the ref lands on the truncating element itself, so truncation detection is
// trivial) and render `popover` nearby. It portals to <body> with fixed
// positioning so it escapes the overflow-y-auto of kanban / horizon columns.
export function useHoverPopover(
  content: ReactNode,
  { whenTruncated = false }: Options = {},
): { triggerProps: HoverProps; popover: ReactNode } {
  const ref = useRef<HTMLElement | null>(null);
  const setRef = useCallback<RefCallback<HTMLElement>>((el) => {
    ref.current = el;
  }, []);

  // Place below the trigger, left-clamped on screen; flip above when there's
  // little room below. `null` skips opening for an un-clipped `whenTruncated`
  // title. The hover-intent / scroll-close core is the shared useHoverAnchor.
  const place = useCallback(
    (r: DOMRect, el: HTMLElement): HoverAnchor | null => {
      if (whenTruncated && el.scrollWidth <= el.clientWidth) return null;
      const left = Math.max(
        EDGE,
        Math.min(r.left, window.innerWidth - POPOVER_MAX - EDGE),
      );
      const flip = r.bottom > window.innerHeight - 200;
      return flip
        ? { left, bottom: window.innerHeight - r.top + GAP }
        : { left, top: r.bottom + GAP };
    },
    [whenTruncated],
  );
  const { anchor, open, close } = useHoverAnchor({
    delay: OPEN_DELAY,
    place,
  });

  const popover =
    anchor &&
    createPortal(
      <div
        style={{ left: anchor.left, top: anchor.top, bottom: anchor.bottom }}
        className="animate-fade-in pointer-events-none fixed z-50 max-w-xs rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600 shadow-lg"
      >
        {content}
      </div>,
      document.body,
    );

  return {
    triggerProps: {
      ref: setRef,
      onMouseEnter: () => {
        if (ref.current) open(ref.current);
      },
      onMouseLeave: close,
    },
    popover,
  };
}

const SUBITEM_CAP = 12;

// Compact sub-item list for the sub-items hover popover.
export function SubItemList({ items }: { items: TodoItem[] }) {
  const shown = items.slice(0, SUBITEM_CAP);
  const extra = items.length - shown.length;
  return (
    <ul className="space-y-1">
      {shown.map((it) => (
        <li key={it.id} className="flex items-center gap-1.5">
          <span
            className={`size-2 shrink-0 rounded-full ${STATUS_STYLE[it.status].dot}`}
          />
          <span
            className={[
              "truncate",
              it.status === "done" || it.status === "dropped"
                ? "text-slate-400 line-through"
                : "",
            ].join(" ")}
          >
            {it.title}
          </span>
        </li>
      ))}
      {extra > 0 && <li className="text-slate-400">+{extra} more</li>}
    </ul>
  );
}

// Detail preview shown in the description hover popover. Only the first line is
// surfaced — any further lines collapse to a trailing ellipsis, nudging the user
// to keep detail short and move long content to the full detail page.
export function DetailPreview({ text }: { text: string }) {
  const { firstLine, hasMore } = detailFirstLine(text);
  // Render the one-line preview as Markdown (read-only), matching the expanded
  // detail in the list. The trailing "…" hint is appended to the Markdown source
  // so it stays inline with the rendered first line.
  return (
    <div className="max-h-48 overflow-hidden">
      <MarkdownEditor
        value={hasMore ? `${firstLine} …` : firstLine}
        editable={false}
        bordered={false}
        minHeight="0"
        textClassName="text-xs text-slate-600"
      />
    </div>
  );
}

import { AutoFocusPlugin } from "@lexical/react/LexicalAutoFocusPlugin";
import { type CSSProperties, useMemo } from "react";
import { useSpellCheck } from "../contexts/SpellCheckContext";
import { navigate } from "../hooks/useRoute";
import {
  HASHTAG_TRANSFORMER,
  HashtagNode,
  HashtagPlugin,
} from "../lexical-hashtag";
import {
  WIKILINK_TRANSFORMER,
  WikiLinkNode,
  WikiLinkPlugin,
} from "../lexical-wikilink";
import type { MarkdownClassNames } from "../lib/lexical-markdown/config/editorConfig";
import LexicalMarkdownEditor from "../lib/lexical-markdown/LexicalMarkdownEditor";
import { PRISM_LANGUAGES } from "../lib/prism";
import ImeTabGuardPlugin from "./ImeTabGuardPlugin";

// Task-list checkbox utilities, kept as consts so the checked/unchecked
// variants stay readable. The `md-nested` variants suppress the checkbox on a
// wrapper <li> that only hosts a nested list, so nested children render a
// single checkbox each. (Mirrors etude-lexical-markdown's tailwind example.)
const TASK_BASE =
  "relative list-none pl-[1.5em] -ml-[1.5em] outline-none " +
  "[&.md-nested]:pl-0 [&.md-nested]:ml-0 [&.md-nested]:no-underline [&.md-nested]:text-inherit";
const TASK_BOX =
  "before:content-[''] before:absolute before:left-0 before:top-[0.2em] before:size-[1em] " +
  "before:rounded-sm before:border before:border-slate-300 before:bg-white before:cursor-pointer " +
  "[&.md-nested]:before:content-none";
const TASK_CHECK =
  "after:content-[''] after:absolute after:left-[0.32em] after:top-[0.28em] after:w-[0.34em] after:h-[0.58em] " +
  "after:rotate-45 after:cursor-pointer after:border-solid after:border-emerald-600 after:border-0 after:border-r-[0.16em] after:border-b-[0.16em] " +
  "[&.md-nested]:after:content-none";

// Curated Tailwind class names for the Markdown nodes. Typography, inline
// formats, lists, and the task-list checkbox are all expressed here; the link
// and code-block nodes opt into the `md-*` hooks that index.css targets.
const CLASS_NAMES: MarkdownClassNames = {
  paragraph: "mb-2 last:mb-0",
  quote: "border-l-2 border-slate-300 pl-3 text-slate-500 my-2",
  heading: {
    h1: "text-2xl font-bold mb-2",
    h2: "text-xl font-bold mb-2",
    h3: "text-lg font-semibold mb-1",
    h4: "font-semibold mb-1",
    h5: "font-semibold mb-1",
    h6: "font-semibold mb-1",
  },
  text: {
    bold: "font-bold",
    italic: "italic",
    strikethrough: "line-through md-strike",
    code: "rounded bg-slate-100 px-1 font-mono text-[0.85em]",
  },
  list: {
    ul: "list-disc ml-5 my-1",
    ol: "list-decimal ml-5 my-1",
    listitem: "mb-0.5",
    listitemUnchecked: `${TASK_BASE} ${TASK_BOX}`,
    listitemChecked: `${TASK_BASE} line-through text-slate-400 ${TASK_BOX} ${TASK_CHECK}`,
    nested: { listitem: "list-none md-nested" },
  },
  link: "md-link",
  linkUrl: "md-link-url",
  linkLabel: "md-link-label",
  autoLink: "md-auto-link",
  codeBlock: "md-code-block",
  codeFence: "md-code-fence",
};

const noop = () => {};

// Tailwind `text-*` size → {font-size, line-height}. The collapsed (link-text-
// only) view of a Markdown link can't inherit the editor's font size — its
// `.md-link` parent is zeroed to hide the raw `[label](url)` syntax — so we hand
// the size to CSS as `--md-link-fs` / `--md-link-lh`, keeping the collapsed
// label the same size as the markup view (index.css `.md-link-label::before`).
const TEXT_SIZE_VARS: Record<string, { fs: string; lh: string }> = {
  "text-xs": { fs: "0.75rem", lh: "1rem" },
  "text-sm": { fs: "0.875rem", lh: "1.25rem" },
  "text-base": { fs: "1rem", lh: "1.5rem" },
  "text-lg": { fs: "1.125rem", lh: "1.75rem" },
  "text-xl": { fs: "1.25rem", lh: "1.75rem" },
};

function linkSizeVars(textClassName: string): Record<string, string> {
  for (const token of textClassName.split(/\s+/)) {
    const size = TEXT_SIZE_VARS[token];
    if (size) return { "--md-link-fs": size.fs, "--md-link-lh": size.lh };
  }
  return {};
}

// Stable references so the editor's initial config / transformer lists stay
// memoized across renders (the wikilink + hashtag nodes / transformers never
// change). Both Todaily-side inline extensions are registered here.
const EXTRA_NODES = [WikiLinkNode, HashtagNode];
const EXTRA_TRANSFORMERS = [WIKILINK_TRANSFORMER, HASHTAG_TRANSFORMER];

// Default wikilink navigation: route to the standalone Wiki page via the hash
// router (App.tsx `#/wiki/:name`). Every editor gets this for free, so `[[…]]`
// links are clickable everywhere (detail / wiki / composer / read-only notes)
// without each call site wiring a handler. Overridable via `onWikiLinkClick`.
function navigateToWiki(name: string): void {
  navigate(`#/wiki/${encodeURIComponent(name)}`);
}

// Default hashtag navigation: route to the cross-cutting tag search page via the
// hash router (App.tsx `#/tag/:name`). Like wikilinks, every editor gets this for
// free, so `#foo` is clickable everywhere (detail / wiki / composer / read-only
// notes) and lands on a page listing everything tagged `foo`. Overridable via
// `onHashtagClick`.
function navigateToTag(tag: string): void {
  navigate(`#/tag/${encodeURIComponent(tag)}`);
}

interface Props {
  value: string;
  onChange?: (markdown: string) => void;
  editable?: boolean;
  placeholder?: string;
  minHeight?: string;
  /**
   * Cap the editor's height. When set, the content area grows from `minHeight`
   * up to `maxHeight` and then scrolls. DetailPage uses this to keep Details
   * compact (1 line, expanding to ~3 before scrolling).
   */
  maxHeight?: string;
  /**
   * Intercept Enter (return `true` to consume it). Used by the activity-log
   * composer for Enter-to-send.
   */
  onEnter?: (event: KeyboardEvent | null) => boolean;
  /**
   * Intercept ArrowUp (return `true` to consume it). The activity-log composer
   * uses this to exit upward to the timeline when the caret is on the first line.
   */
  onArrowUp?: (event: KeyboardEvent | null) => boolean;
  /**
   * Debounce window in ms for `onChange`. The composer passes `0` so the latest
   * Markdown is available synchronously when Enter fires.
   */
  onChangeDebounceMs?: number;
  /**
   * Wrap the editor in the bordered, padded box. Default `true`; the activity
   * log passes `false` to render notes as bare, dense text.
   */
  bordered?: boolean;
  /**
   * Tailwind padding classes for the content area. Defaults to `px-3 py-2` when
   * `bordered`, otherwise none. The same padding is applied to the placeholder
   * so it lines up with the first typed character regardless of how much inset
   * the caller asks for (DetailPage's borderless-but-padded description uses
   * this instead of baking padding into `className`).
   */
  padding?: string;
  /**
   * Tailwind classes for the editor's base font size / color. Default
   * `text-sm text-slate-700`; the activity log bumps this up so notes read
   * comfortably in the timeline.
   */
  textClassName?: string;
  /**
   * Handle a click on a `[[wikilink]]` token. Defaults to navigating to the
   * standalone Wiki page (`#/wiki/:name`) via the hash router, so wikilinks are
   * clickable in every editor without extra wiring.
   */
  onWikiLinkClick?: (name: string) => void;
  /**
   * Handle a click on a `#hashtag` token. Defaults to navigating to the
   * cross-cutting tag search page (`#/tag/:name`) via the hash router, so
   * hashtags are clickable in every editor (mirrors `onWikiLinkClick`).
   */
  onHashtagClick?: (tag: string) => void;
  /**
   * Focus the editor on mount. The Wiki view sets this for a brand-new page so
   * the cursor lands in the body ready to type (the editor remounts per page via
   * its `key`, so this fires once per page open, not on every keystroke).
   */
  autoFocus?: boolean;
  /**
   * Extra Tailwind classes merged onto the wrapper. DetailPage uses this to give
   * the borderless description a hover background, hinting it's editable.
   */
  className?: string;
}

// Thin adapter over the vendored etude-lexical-markdown editor
// (client/lib/lexical-markdown). Keeps Todaily's small prop surface
// (value/onChange/editable/placeholder/minHeight) stable for DetailPage while
// delegating the actual Markdown round-trip, checklists, links, code blocks
// (Prism-highlighted), and debounced onChange to the library.
//
// The library re-controls from `value`, but callers still pass a stable `key`
// (item id + field) so navigating between items remounts cleanly.
export function MarkdownEditor({
  value,
  onChange,
  editable = true,
  placeholder = "",
  minHeight = "6rem",
  maxHeight,
  onEnter,
  onArrowUp,
  onChangeDebounceMs,
  bordered = true,
  padding,
  textClassName = "text-sm text-slate-700",
  onWikiLinkClick = navigateToWiki,
  onHashtagClick = navigateToTag,
  autoFocus = false,
  className = "",
}: Props) {
  const spellCheck = useSpellCheck();
  const contentEditableProps = useMemo(
    () => ({
      spellCheck,
      style: maxHeight
        ? { minHeight, maxHeight, overflowY: "auto" as const }
        : { minHeight },
    }),
    [spellCheck, minHeight, maxHeight],
  );

  const extraPlugins = useMemo(
    () => (
      <>
        <ImeTabGuardPlugin />
        <WikiLinkPlugin onWikiLinkClick={onWikiLinkClick} />
        <HashtagPlugin onHashtagClick={onHashtagClick} />
        {autoFocus && <AutoFocusPlugin />}
      </>
    ),
    [onWikiLinkClick, onHashtagClick, autoFocus],
  );

  // Content padding lives in one place so the placeholder can mirror it exactly
  // (see below). Bordered editors default to `px-3 py-2`; borderless ones to
  // none, unless the caller overrides via `padding`.
  const pad = padding ?? (bordered ? "px-3 py-2" : "");

  return (
    <div
      className={[
        bordered
          ? `relative rounded border border-slate-200 ${pad} ${textClassName} focus-within:border-primary-300`
          : `relative ${pad} ${textClassName}`,
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      style={linkSizeVars(textClassName) as CSSProperties}
    >
      <LexicalMarkdownEditor
        value={value}
        onChange={onChange ?? noop}
        editable={editable}
        namespace="todaily-md"
        // Reverse the default link gesture: a plain click opens the URL in the
        // browser, cmd/ctrl+click edits the link. A plain click only opens on a
        // genuine click (not a drag/selection), so selecting across a link is safe.
        linkClickBehavior="open"
        classNames={CLASS_NAMES}
        prismLanguages={PRISM_LANGUAGES}
        className="outline-none lexical-md__content"
        contentEditableProps={contentEditableProps}
        onEnter={onEnter}
        onArrowUp={onArrowUp}
        onChangeDebounceMs={onChangeDebounceMs}
        extraNodes={EXTRA_NODES}
        extraTransformers={EXTRA_TRANSFORMERS}
        extraPlugins={extraPlugins}
        // Keep blank lines verbatim across the Markdown round-trip so
        // "a\n\n\n\nb" survives a save → reload cycle instead of collapsing to
        // a single paragraph break (Lexical drops empty paragraphs by default).
        shouldPreserveNewLines
        ariaPlaceholder={placeholder}
        placeholder={
          placeholder ? (
            // Mirror the content area's padding so the placeholder lines up with
            // the first typed character. `inset-0` spans the box and the shared
            // `pad` insets the text to match the ContentEditable's content box,
            // regardless of how much padding the caller asks for (no drift).
            <span
              className={`pointer-events-none absolute inset-0 select-none text-slate-300 ${pad}`}
            >
              {placeholder}
            </span>
          ) : undefined
        }
      />
    </div>
  );
}

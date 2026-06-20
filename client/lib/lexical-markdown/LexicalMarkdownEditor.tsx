import type { Transformer } from "@lexical/markdown";
import { CheckListPlugin } from "@lexical/react/LexicalCheckListPlugin";
import { LexicalComposer } from "@lexical/react/LexicalComposer";
import {
  ContentEditable,
  type ContentEditableProps,
} from "@lexical/react/LexicalContentEditable";
import { EditorRefPlugin } from "@lexical/react/LexicalEditorRefPlugin";
import { LexicalErrorBoundary } from "@lexical/react/LexicalErrorBoundary";
import { HistoryPlugin } from "@lexical/react/LexicalHistoryPlugin";
import { ListPlugin } from "@lexical/react/LexicalListPlugin";
import { MarkdownShortcutPlugin } from "@lexical/react/LexicalMarkdownShortcutPlugin";
import { RichTextPlugin } from "@lexical/react/LexicalRichTextPlugin";
import { TabIndentationPlugin } from "@lexical/react/LexicalTabIndentationPlugin";
import type {
  EditorThemeClasses,
  Klass,
  LexicalEditor,
  LexicalNode,
  LexicalNodeReplacement,
} from "lexical";
import {
  type ReactNode,
  type RefCallback,
  type RefObject,
  useMemo,
  useRef,
} from "react";
import {
  createInitialConfig,
  type MarkdownClassNames,
} from "./config/editorConfig";
import {
  type MarkdownFeatureFlags,
  resolveMarkdownFeatures,
} from "./config/features";
import {
  createMarkdownShortcutTransformers,
  createMarkdownTransformers,
} from "./config/transformers";
import ArrowUpKeyPlugin from "./plugins/ArrowUpKeyPlugin";
import BlockquoteBehaviorPlugin from "./plugins/BlockquoteBehaviorPlugin";
import CheckListShortcutPlugin from "./plugins/CheckListShortcutPlugin";
import CodeHighlightingPlugin, {
  type LanguageAliases,
  type PrismLanguages,
} from "./plugins/CodeHighlightingPlugin";
import ControlledValuePlugin from "./plugins/ControlledValuePlugin";
import EnterKeyPlugin from "./plugins/EnterKeyPlugin";
import HorizontalRulePlugin from "./plugins/HorizontalRulePlugin";
import InitialValuePlugin from "./plugins/InitialValuePlugin";
import InlineFormatBehaviorPlugin from "./plugins/InlineFormatBehaviorPlugin";
import ListBehaviorPlugin from "./plugins/ListBehaviorPlugin";
import type { LinkClickBehavior } from "./plugins/linkClickBehavior";
import MarkdownAutoLinkPlugin from "./plugins/MarkdownAutoLinkPlugin";
import MarkdownCodeBlockPlugin from "./plugins/MarkdownCodeBlockPlugin";
import MarkdownLinkPlugin from "./plugins/MarkdownLinkPlugin";
import OnChangePlugin from "./plugins/OnChangePlugin";

export interface LexicalMarkdownEditorProps {
  value: string;
  onChange: (markdown: string) => void;
  namespace?: string;
  ariaPlaceholder?: string;
  placeholder?: ReactNode;
  className?: string;
  rootClassName?: string;
  /**
   * Curated class names for the Markdown nodes the editor renders, merged into
   * the Lexical theme. Slots left undefined render as bare semantic tags
   * (`h1`, `blockquote`, `strong`, …) so host CSS can target them by tag;
   * supply a class only where a tag cannot disambiguate the element (list-item
   * state, `strikethrough`). For best results memoize the object so the
   * editor's initial config stays stable across renders.
   */
  classNames?: MarkdownClassNames;
  /**
   * Raw Lexical theme override. Deep-merged on top of `classNames` (and the
   * built-in Prism `codeHighlight` tokens) for full control. Prefer
   * `classNames` for the common case.
   */
  theme?: EditorThemeClasses;
  contentEditableProps?: Partial<
    Omit<ContentEditableProps, "placeholder" | "aria-placeholder">
  >;
  /**
   * Debounce window in ms for onChange emission. Default 100.
   */
  onChangeDebounceMs?: number;
  /**
   * Prism grammars to use for code highlighting. When omitted, the plugin
   * falls back to whatever the host application has registered globally via
   * side-effect imports (e.g. `import "prismjs/components/prism-typescript"`).
   */
  prismLanguages?: PrismLanguages;
  /**
   * Custom aliases mapping fence language identifier to grammar key. Merged
   * with the plugin's built-in defaults (`js -> javascript`, etc.).
   */
  languageAliases?: LanguageAliases;
  /**
   * Toggle individual Markdown syntax features. Omitted keys fall back to
   * defaults (every feature is enabled).
   */
  features?: Partial<MarkdownFeatureFlags>;
  /**
   * Controls how Enter behaves inside a blockquote. With this flag (default
   * `true`), pressing Enter on an already-empty quoted paragraph exits the
   * blockquote and starts a plain paragraph after it (trailing quoted blocks
   * are preserved in a new quote). Set to `false` to keep Enter inside the
   * blockquote. Backspace always handles quote boundaries (unwrapping the
   * first line, merging adjacent quotes) regardless of this flag.
   */
  blockquoteExitOnEmptyEnter?: boolean;
  /**
   * Swaps which mouse gesture opens a link's URL vs. edits it. With `"edit"`
   * (default), a plain click edits (places the caret / reveals the markdown
   * source) and cmd/ctrl+click opens the URL — the historical behavior. With
   * `"open"`, a plain click opens the URL and cmd/ctrl+click edits. A plain
   * click only opens when it is a genuine click (not a drag or text selection),
   * so selecting across a link never opens it. Applies to both explicit
   * `[label](url)` links and auto-links.
   */
  linkClickBehavior?: LinkClickBehavior;
  /**
   * When `false`, the editor renders read-only: no text input, history, or
   * markdown shortcuts. Defaults to `true`.
   */
  editable?: boolean;
  /**
   * Optional host hook to intercept Enter before the built-in list/markdown
   * behaviors. Return `true` to consume the event (suppress the default
   * newline / list split), `false` to let Lexical handle it. Inspect
   * `event.shiftKey` for Shift+Enter. Memoize the callback so the underlying
   * command registration is stable.
   */
  onEnter?: (event: KeyboardEvent | null) => boolean;
  /**
   * Optional host hook to intercept ArrowUp before the default caret movement.
   * Return `true` to consume the event (the caret stays put), `false` to let
   * Lexical handle it. Todaily's activity-log composer uses this to exit upward
   * to the timeline when the caret is on the first line. Memoize the callback so
   * the underlying command registration is stable.
   */
  onArrowUp?: (event: KeyboardEvent | null) => boolean;
  /**
   * Host-supplied Lexical nodes registered alongside the built-in Markdown
   * nodes. Generic extension seam (VENDOR.md local change #3) — must be a
   * stable reference so the composer config stays memoized.
   */
  extraNodes?: ReadonlyArray<Klass<LexicalNode> | LexicalNodeReplacement>;
  /**
   * Host-supplied Markdown transformers appended to both the round-trip and the
   * typing-shortcut transformer lists, so a custom syntax (e.g. `[[wikilink]]`)
   * both round-trips through `value`/`onChange` and converts live as the user
   * types. Generic extension seam; pair with `extraNodes` + `extraPlugins`.
   */
  extraTransformers?: Transformer[];
  /**
   * Host-supplied plugins rendered inside the composer (so they can use
   * `useLexicalComposerContext`). Generic extension seam for behavior the
   * editor doesn't ship (e.g. the wikilink node transform + click handler).
   */
  extraPlugins?: ReactNode;
  /**
   * Preserve blank lines verbatim across the Markdown round-trip. When `false`
   * (default, upstream behavior), empty paragraphs are dropped on import and
   * consecutive lines are merged into a single paragraph (soft line breaks).
   * When `true`, every newline maps to its own paragraph, so blank lines
   * survive a save → reload cycle (`$convertFromMarkdownString` /
   * `$convertToMarkdownString`'s `shouldPreserveNewLines`).
   */
  shouldPreserveNewLines?: boolean;
  /**
   * Receives the underlying Lexical editor instance. Use it to call standard
   * Lexical APIs such as `$generateHtmlFromNodes` from `@lexical/html`:
   * `editorRef.current?.read(() => $generateHtmlFromNodes(editorRef.current!))`.
   */
  editorRef?:
    | RefCallback<LexicalEditor>
    | RefObject<LexicalEditor | null | undefined>;
}

export default function LexicalMarkdownEditor({
  value,
  onChange,
  namespace = "LexicalMarkdownEditor",
  ariaPlaceholder,
  placeholder,
  className,
  rootClassName,
  classNames,
  theme,
  contentEditableProps,
  onChangeDebounceMs,
  prismLanguages,
  languageAliases,
  features,
  blockquoteExitOnEmptyEnter = true,
  linkClickBehavior = "edit",
  editable = true,
  onEnter,
  onArrowUp,
  extraNodes,
  extraTransformers,
  extraPlugins,
  shouldPreserveNewLines = false,
  editorRef,
}: LexicalMarkdownEditorProps) {
  const resolvedFeatures = useMemo(
    () => resolveMarkdownFeatures(features),
    [features],
  );

  const initialConfig = useMemo(
    () =>
      createInitialConfig({
        namespace,
        features: resolvedFeatures,
        classNames,
        theme,
        editable,
        extraNodes,
      }),
    [namespace, resolvedFeatures, classNames, theme, editable, extraNodes],
  );

  const transformers = useMemo(
    () => [
      ...createMarkdownTransformers(resolvedFeatures),
      ...(extraTransformers ?? []),
    ],
    [resolvedFeatures, extraTransformers],
  );

  const shortcutTransformers = useMemo(
    () => [
      ...createMarkdownShortcutTransformers(resolvedFeatures),
      ...(extraTransformers ?? []),
    ],
    [resolvedFeatures, extraTransformers],
  );

  // Force re-mount of the LexicalComposer when the set of enabled features
  // (and therefore the registered nodes/plugins) changes; Lexical does not
  // support adding/removing nodes after initialization.
  const composerKey = useMemo(
    () => `${namespace}|${editable}|${JSON.stringify(resolvedFeatures)}`,
    [namespace, editable, resolvedFeatures],
  );

  const lastEmittedRef = useRef<string | null>(null);

  const rootClass = ["lexical-md", rootClassName].filter(Boolean).join(" ");

  const contentEditable =
    placeholder !== undefined ? (
      <ContentEditable
        {...contentEditableProps}
        className={className}
        aria-placeholder={ariaPlaceholder ?? ""}
        placeholder={<span>{placeholder}</span>}
      />
    ) : (
      <ContentEditable {...contentEditableProps} className={className} />
    );

  return (
    <LexicalComposer key={composerKey} initialConfig={initialConfig}>
      <div className={rootClass}>
        <RichTextPlugin
          contentEditable={contentEditable}
          ErrorBoundary={LexicalErrorBoundary}
        />
        {editable && <HistoryPlugin />}
        {editable && onEnter && <EnterKeyPlugin onEnter={onEnter} />}
        {editable && onArrowUp && <ArrowUpKeyPlugin onArrowUp={onArrowUp} />}
        {resolvedFeatures.list && <ListPlugin />}
        {resolvedFeatures.blockquote && resolvedFeatures.list && (
          <ListBehaviorPlugin />
        )}
        <TabIndentationPlugin />
        {resolvedFeatures.list && resolvedFeatures.taskList && (
          <CheckListPlugin />
        )}
        {resolvedFeatures.list && resolvedFeatures.taskList && (
          <CheckListShortcutPlugin />
        )}
        {resolvedFeatures.link && (
          <MarkdownLinkPlugin clickBehavior={linkClickBehavior} />
        )}
        {/* Must mount after MarkdownLinkPlugin so the explicit-link TextNode
            transform runs first and autolink never claims an explicit link's
            URL. */}
        {resolvedFeatures.autoLink && (
          <MarkdownAutoLinkPlugin clickBehavior={linkClickBehavior} />
        )}
        {resolvedFeatures.codeBlock && <MarkdownCodeBlockPlugin />}
        {resolvedFeatures.codeBlock && (
          <CodeHighlightingPlugin
            languages={prismLanguages}
            languageAliases={languageAliases}
          />
        )}
        {resolvedFeatures.horizontalRule && <HorizontalRulePlugin />}
        {resolvedFeatures.blockquote && (
          <BlockquoteBehaviorPlugin
            exitOnEmptyLine={blockquoteExitOnEmptyEnter}
            features={resolvedFeatures}
          />
        )}
        {(resolvedFeatures.inlineCode ||
          resolvedFeatures.bold ||
          resolvedFeatures.italic ||
          resolvedFeatures.strikethrough) && <InlineFormatBehaviorPlugin />}
        {editable && (
          <MarkdownShortcutPlugin transformers={shortcutTransformers} />
        )}
        <InitialValuePlugin
          value={value}
          transformers={transformers}
          shouldPreserveNewLines={shouldPreserveNewLines}
        />
        {editable && (
          <ControlledValuePlugin
            value={value}
            transformers={transformers}
            lastEmittedRef={lastEmittedRef}
            shouldPreserveNewLines={shouldPreserveNewLines}
          />
        )}
        {editable && (
          <OnChangePlugin
            onChange={onChange}
            transformers={transformers}
            lastEmittedRef={lastEmittedRef}
            debounceMs={onChangeDebounceMs}
            shouldPreserveNewLines={shouldPreserveNewLines}
          />
        )}
        {extraPlugins}
        {editorRef && <EditorRefPlugin editorRef={editorRef} />}
      </div>
    </LexicalComposer>
  );
}

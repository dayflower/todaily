# Vendored: etude-lexical-markdown

This directory is a vendored copy of the `src/` of
[dayflower/etude-lexical-markdown](https://github.com/dayflower/etude-lexical-markdown)
(MIT — see [LICENSE](./LICENSE)).

- Source commit: `229b39c` (v0.5.0)
- Test files (`*.test.ts`, `*.browser.test.tsx`) were omitted.
- Upstream surface added since v0.1.2 (all byte-for-byte upstream): HTML export —
  the `editorRef` prop (+ `EditorRefPlugin`) on `LexicalMarkdownEditor`,
  `exportDOM` / `importDOM` on the link/code-block nodes, and the
  `getEditorHtml` / `markdownToHtml` helpers (the latter pulls in
  `@lexical/headless`, added to Todaily's `package.json` dependencies); plus
  escaped-bracket support in Markdown links (`markdownLinkEscape.ts`). Todaily
  does not consume the HTML-export surface.
- Auto-link feature added in v0.3.0 (byte-for-byte upstream): the
  `autoLink` feature flag (default `true`), `MarkdownAutoLinkNode` +
  `MarkdownAutoLinkPlugin` (decorate bare `scheme://…` URLs, cmd/ctrl+click to
  open), and the `autoLink` class slot on `MarkdownClassNames` / `MarkdownTheme`.
  Todaily DOES consume this: `MarkdownEditor.tsx` maps `autoLink: "md-auto-link"`
  and `client/index.css` styles `.md-auto-link` (mirrors the `md-link`
  convention).
- Upstream surface added in v0.4.0 (byte-for-byte upstream): (a) cmd/ctrl+click
  now opens a regular `[label](url)` link too (not just bare auto-links), with a
  native `title` tooltip of the destination — `MarkdownLinkNode` /
  `MarkdownLinkPlugin`; (b) a `useModifierCursorState` hook that toggles the
  `data-mod-pressed` (`DATA_ATTR.MOD_PRESSED`) attribute on the editor root while
  cmd/ctrl is held, used by both link plugins; (c) `InlineFormatBehaviorPlugin` +
  `useInlineFormatBoundaryBehavior` clearing inline format at code-span
  boundaries. Todaily DOES consume the modifier-cursor surface: `client/index.css`
  keys `[data-mod-pressed] .md-auto-link:hover` / `.md-link:hover { cursor:
  pointer }` off it (this replaced a Todaily-side `useModifierKeyClass` workaround
  that toggled a `.mod-key` class on `<html>`, removed when syncing to v0.4.0).
- Upstream surface added in v0.5.0 (byte-for-byte upstream): the
  `linkClickBehavior` prop (`"edit" | "open"`, default `"edit"`) on
  `LexicalMarkdownEditor`, threaded as `clickBehavior` into both link plugins, the
  new `plugins/linkClickBehavior.ts` helper (gesture selection + drag-safety
  guard), and the `useModifierCursorState` hook now taking the behavior so it arms
  `data-mod-pressed` by default in `"open"` mode. `"open"` swaps the gestures: a
  plain click opens the URL (only on a genuine click, not a drag/selection) and
  cmd/ctrl+click edits. Todaily DOES consume this: `MarkdownEditor.tsx` passes
  `linkClickBehavior="open"`, and `client/index.css`'s `[data-mod-pressed]`
  cursor rules work unchanged (the hook inverts the attribute's resting state).
- Local changes (the only ones):
  1. `LexicalMarkdownEditor` / `createInitialConfig` gained an `editable` prop
     for read-only rendering (comments, the Archived view).
  2. `LexicalMarkdownEditor` gained an optional `onEnter` prop wired to a new
     `plugins/EnterKeyPlugin.tsx`, letting the host intercept Enter before the
     list/markdown behaviors (the activity-log composer's Enter-to-send).
  3. Generic extension seams: `LexicalMarkdownEditor` gained `extraNodes` /
     `extraTransformers` / `extraPlugins` props (and `createInitialConfig` an
     `extraNodes` param), so a host can register custom nodes + transformers +
     plugins without forking the editor. Todaily uses these to add `[[wikilink]]`
     support, whose feature code lives Todaily-side in `client/lexical-wikilink/`.
     The seams are feature-agnostic; the editor ships no wikilink knowledge.
  4. `LexicalMarkdownEditor` gained an optional `shouldPreserveNewLines` prop
     (default `false`, upstream behavior), threaded into the
     `InitialValuePlugin` / `ControlledValuePlugin` / `OnChangePlugin`
     `$convertFromMarkdownString` / `$convertToMarkdownString` calls. Todaily
     passes `true` (see `MarkdownEditor.tsx`) so blank lines survive the
     Markdown round-trip instead of being dropped as empty paragraphs.
  5. `LexicalMarkdownEditor` gained an optional `onArrowUp` prop wired to a new
     `plugins/ArrowUpKeyPlugin.tsx` (mirrors `onEnter` / `EnterKeyPlugin`),
     letting the host intercept ArrowUp before the default caret movement. The
     activity-log composer uses it to exit upward to the timeline when the caret
     is on the first line (keyboard-navigation feedback).
  Everything else is byte-for-byte upstream.
- Todaily's `tsconfig.json` intentionally leaves `noUncheckedIndexedAccess` and
  `noImplicitOverride` off so this vendored code type-checks as-is (upstream
  does not use those flags). Keep them off, or this directory would need
  per-method `override` modifiers and indexed-access guards on every re-sync.

Consumed through the thin adapter at
[`client/components/MarkdownEditor.tsx`](../../components/MarkdownEditor.tsx),
which supplies Todaily's Tailwind `classNames` and Prism languages, and plugs
the wikilink node/transformer/plugin into the extension seams. Styling hooks
(`md-link`, `md-code-block`, `hr`, `[data-wikilink]`) live in `client/index.css`.

To re-sync with upstream, re-copy `src/` and re-apply the five local changes
above (`editable`, `onEnter`, the generic extension seams,
`shouldPreserveNewLines`, and `onArrowUp`).

# Vendored: etude-lexical-markdown

This directory is a vendored copy of the `src/` of
[dayflower/etude-lexical-markdown](https://github.com/dayflower/etude-lexical-markdown)
(MIT — see [LICENSE](./LICENSE)).

- Source commit: `247fd83` (v0.2.1)
- Test files (`*.test.ts`, `*.browser.test.tsx`) were omitted.
- Upstream surface added since v0.1.2 (all byte-for-byte upstream, no local
  wiring): HTML export — the `editorRef` prop (+ `EditorRefPlugin`) on
  `LexicalMarkdownEditor`, `exportDOM` / `importDOM` on the link/code-block
  nodes, and the `getEditorHtml` / `markdownToHtml` helpers (the latter pulls in
  `@lexical/headless`, added to Todaily's `package.json` dependencies); plus
  escaped-bracket support in Markdown links (`markdownLinkEscape.ts`). Todaily
  does not yet consume any of this.
- Local changes (the only ones):
  1. `LexicalMarkdownEditor` / `createInitialConfig` gained an `editable` prop
     for read-only rendering (comments, the Archived view).
  2. `LexicalMarkdownEditor` gained an optional `onEnter` prop wired to a new
     `plugins/EnterKeyPlugin.tsx`, letting the host intercept Enter before the
     list/markdown behaviors (the activity-log composer's Enter-to-send,
     PLAN-ACTIVITY D1).
  3. Generic extension seams: `LexicalMarkdownEditor` gained `extraNodes` /
     `extraTransformers` / `extraPlugins` props (and `createInitialConfig` an
     `extraNodes` param), so a host can register custom nodes + transformers +
     plugins without forking the editor. Todaily uses these to add `[[wikilink]]`
     support, whose feature code lives Todaily-side in `client/lexical-wikilink/`
     (see notes/PLAN-WIKILINK.ja.md). The seams are feature-agnostic; the editor
     ships no wikilink knowledge.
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
     is on the first line (PLAN-KEYBOARD keyboard-navigation feedback).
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

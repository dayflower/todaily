# Vendored: etude-lexical-markdown

This directory is a vendored copy of the `src/` of
[dayflower/etude-lexical-markdown](https://github.com/dayflower/etude-lexical-markdown)
(MIT — see [LICENSE](./LICENSE)).

- Source commit: `bbfb4e2` (v0.1.2)
- Test files (`*.test.ts`, `*.browser.test.tsx`) were omitted.
- Local changes (the only ones):
  1. `LexicalMarkdownEditor` / `createInitialConfig` gained an `editable` prop
     for read-only rendering (comments, the Archived view).
  2. `LexicalMarkdownEditor` gained an optional `onEnter` prop wired to a new
     `plugins/EnterKeyPlugin.tsx`, letting the host intercept Enter before the
     list/markdown behaviors (the activity-log composer's Enter-to-send,
     PLAN-ACTIVITY D1).
  Everything else is byte-for-byte upstream.
- Todaily's `tsconfig.json` intentionally leaves `noUncheckedIndexedAccess` and
  `noImplicitOverride` off so this vendored code type-checks as-is (upstream
  does not use those flags). Keep them off, or this directory would need
  per-method `override` modifiers and indexed-access guards on every re-sync.

Consumed through the thin adapter at
[`client/components/MarkdownEditor.tsx`](../../components/MarkdownEditor.tsx),
which supplies Todaily's Tailwind `classNames` and Prism languages. Styling
hooks (`md-link`, `md-code-block`, `hr`) live in `client/index.css`.

To re-sync with upstream, re-copy `src/` and re-apply the `editable` change.

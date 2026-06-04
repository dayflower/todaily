import { CodeHighlightNode, CodeNode } from "@lexical/code";
import { LinkNode } from "@lexical/link";
import { ListItemNode, ListNode } from "@lexical/list";
import {
  $convertFromMarkdownString,
  $convertToMarkdownString,
  CHECK_LIST,
  TRANSFORMERS as MD_TRANSFORMERS,
} from "@lexical/markdown";
import { CheckListPlugin } from "@lexical/react/LexicalCheckListPlugin";
import { LexicalComposer } from "@lexical/react/LexicalComposer";
import { ContentEditable } from "@lexical/react/LexicalContentEditable";
import { LexicalErrorBoundary } from "@lexical/react/LexicalErrorBoundary";
import { HistoryPlugin } from "@lexical/react/LexicalHistoryPlugin";
import { LinkPlugin } from "@lexical/react/LexicalLinkPlugin";
import { ListPlugin } from "@lexical/react/LexicalListPlugin";
import { MarkdownShortcutPlugin } from "@lexical/react/LexicalMarkdownShortcutPlugin";
import { OnChangePlugin } from "@lexical/react/LexicalOnChangePlugin";
import { RichTextPlugin } from "@lexical/react/LexicalRichTextPlugin";
import { HeadingNode, QuoteNode } from "@lexical/rich-text";
import { useRef } from "react";

// Checklist transformer must precede the bullet-list one so "- [ ]" wins.
const TRANSFORMERS = [CHECK_LIST, ...MD_TRANSFORMERS];

const theme = {
  paragraph: "mb-2 last:mb-0",
  heading: {
    h1: "text-xl font-bold mb-2",
    h2: "text-lg font-bold mb-2",
    h3: "text-base font-semibold mb-1",
  },
  quote: "border-l-2 border-slate-300 pl-3 text-slate-500 my-2",
  list: {
    ul: "list-disc ml-5 my-1",
    ol: "list-decimal ml-5 my-1",
    listitem: "mb-0.5",
    listitemChecked: "ed-checklist-item ed-checklist-checked",
    listitemUnchecked: "ed-checklist-item",
    nested: { listitem: "list-none" },
  },
  link: "text-blue-600 underline",
  text: {
    bold: "font-bold",
    italic: "italic",
    strikethrough: "line-through",
    code: "rounded bg-slate-100 px-1 font-mono text-[0.85em]",
  },
  code: "block rounded bg-slate-100 p-2 my-2 font-mono text-sm overflow-x-auto",
};

interface Props {
  value: string;
  onChange?: (markdown: string) => void;
  editable?: boolean;
  placeholder?: string;
  minHeight?: string;
}

// Controlled-on-mount Markdown editor backed by Lexical. Initializes from
// `value` once; emits Markdown via `onChange` on edits. Follows the approach of
// dayflower/etude-lexical-markdown (markdown round-trip + checklists), built on
// the official @lexical packages.
//
// Note: it is NOT re-controlled from `value` after mount, so callers should give
// it a stable `key` (e.g. item id + field) to force a fresh editor when the
// underlying entity changes.
export function MarkdownEditor({
  value,
  onChange,
  editable = true,
  placeholder = "",
  minHeight = "6rem",
}: Props) {
  // Remember the last serialized markdown so we don't echo the initial state
  // back through onChange (OnChangePlugin fires once on mount).
  const lastEmitted = useRef(value);

  const initialConfig = {
    namespace: "todaily-md",
    editable,
    theme,
    nodes: [
      HeadingNode,
      QuoteNode,
      ListNode,
      ListItemNode,
      CodeNode,
      CodeHighlightNode,
      LinkNode,
    ],
    editorState: () => $convertFromMarkdownString(value, TRANSFORMERS),
    onError: (error: Error) => {
      throw error;
    },
  };

  return (
    <div className="relative rounded border border-slate-200 px-3 py-2 text-sm text-slate-700 focus-within:border-blue-300">
      <LexicalComposer initialConfig={initialConfig}>
        <RichTextPlugin
          contentEditable={
            <ContentEditable
              className="outline-none"
              style={{ minHeight }}
              aria-placeholder={placeholder}
              placeholder={
                <div className="pointer-events-none absolute left-3 top-2 select-none text-slate-300">
                  {placeholder}
                </div>
              }
            />
          }
          ErrorBoundary={LexicalErrorBoundary}
        />
        <HistoryPlugin />
        <ListPlugin />
        <CheckListPlugin />
        <LinkPlugin />
        <MarkdownShortcutPlugin transformers={TRANSFORMERS} />
        {editable && onChange && (
          <OnChangePlugin
            ignoreSelectionChange
            onChange={(editorState) => {
              editorState.read(() => {
                const md = $convertToMarkdownString(TRANSFORMERS);
                if (md !== lastEmitted.current) {
                  lastEmitted.current = md;
                  onChange(md);
                }
              });
            }}
          />
        )}
      </LexicalComposer>
    </div>
  );
}

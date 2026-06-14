// The Slack-style "commit an inline edit" decision shared by the note / comment
// bubbles and their replies (REFACTOR-OVERVIEW #4). Trimming an editor down to
// nothing deletes the entry; an unchanged body is a no-op; anything else saves
// the trimmed text. Kept pure (no React) so it can be unit-tested directly.

export type CommitAction =
  | { kind: "delete" }
  | { kind: "save"; body: string }
  | { kind: "noop" };

export function decideCommit(draft: string, original: string): CommitAction {
  const body = draft.trim();
  if (body === "") return { kind: "delete" };
  if (body !== original) return { kind: "save", body };
  return { kind: "noop" };
}

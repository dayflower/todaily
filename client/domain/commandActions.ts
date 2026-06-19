// Slash-command action schema + validator (SPEC#commands).
//
// A slash command prints JSON to stdout; that JSON describes one or more
// "actions" the app then performs through its existing mutators. This module is
// pure TS (no React / DOM / Node) so it is shared: the renderer validates a
// command's `output` here before dispatching, and the unit tests exercise it
// directly. The main process only parses the JSON — it never interprets it — so
// the discriminant + shape checks live here, on the renderer side of the seam.
//
// Accepted stdout shapes (all normalize to a flat action list):
//   - a single action object:            { "action": "append-log", ... }
//   - an array of action objects:        [ { ... }, { ... } ]
//   - an envelope object:                { "actions": [ { ... } ] }
//
// First-cut actions (the union is open for `create-item` etc. later):
//   - append-log    : append a Markdown note to the Timeline activity log.
//   - create-meeting: register one or more meetings in the day-scoped list.

// Append a Markdown note to the Timeline (maps to `store.appendLog`).
export interface AppendLogAction {
  action: "append-log";
  body: string;
}

// One meeting to register: a required `title`, optional long-form `notes`, and
// an optional `starred` flag (the JSON key is `star`).
export interface MeetingDraft {
  title: string;
  notes?: string;
  starred?: boolean;
}

// Register meetings in the day-scoped Meetings list (maps to `addMeetings` + a
// notes write per draft). Always a non-empty `items` array — one entry per
// meeting, each with its own title and optional notes.
export interface CreateMeetingAction {
  action: "create-meeting";
  items: MeetingDraft[];
}

export type CommandAction = AppendLogAction | CreateMeetingAction;

// The outcome of validating a command's stdout: the actions that passed, plus a
// human-readable message for every element that was rejected (so the renderer
// can surface partial success — dispatch the valid ones, toast the rest).
export interface ValidateResult {
  valid: CommandAction[];
  errors: string[];
}

// Pull the flat list of candidate action values out of any accepted shape.
// Returns `null` when the top-level value isn't one of the three forms.
function toCandidates(output: unknown): unknown[] | null {
  if (Array.isArray(output)) return output;
  if (output !== null && typeof output === "object") {
    const envelope = (output as { actions?: unknown }).actions;
    if (Array.isArray(envelope)) return envelope;
    // A bare single action object.
    return [output];
  }
  return null;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

// Validate one candidate into a `CommandAction`, or return an error message.
function validateOne(raw: unknown, index: number): CommandAction | string {
  const at = `Action ${index + 1}`;
  if (!isPlainObject(raw)) return `${at}: not an object.`;
  const action = raw.action;
  if (typeof action !== "string") {
    return `${at}: missing string "action" field.`;
  }
  switch (action) {
    case "append-log": {
      if (typeof raw.body !== "string" || raw.body.trim() === "") {
        return `${at} (append-log): "body" must be a non-empty string.`;
      }
      return { action: "append-log", body: raw.body };
    }
    case "create-meeting": {
      // A non-empty `items` array; each entry has a non-empty `title` and an
      // optional `notes` string. Entries with a blank/missing title are dropped.
      if (!Array.isArray(raw.items)) {
        return `${at} (create-meeting): "items" must be an array of { title, notes? }.`;
      }
      const items: MeetingDraft[] = [];
      for (const entry of raw.items) {
        if (!isPlainObject(entry)) continue;
        const title = typeof entry.title === "string" ? entry.title.trim() : "";
        if (title === "") continue;
        const draft: MeetingDraft = { title };
        if (typeof entry.notes === "string") draft.notes = entry.notes;
        if (typeof entry.star === "boolean") draft.starred = entry.star;
        items.push(draft);
      }
      if (items.length === 0) {
        return `${at} (create-meeting): "items" needs at least one entry with a non-empty "title".`;
      }
      return { action: "create-meeting", items };
    }
    default:
      return `${at}: unknown action "${action}".`;
  }
}

// Validate a command's parsed stdout into actions. An empty / null output (a
// command that did its work without asking the app to do anything) is valid and
// yields no actions and no errors.
export function validateActions(output: unknown): ValidateResult {
  if (output === null || output === undefined) {
    return { valid: [], errors: [] };
  }
  const candidates = toCandidates(output);
  if (candidates === null) {
    return {
      valid: [],
      errors: [
        "Output must be an action object, an array, or { actions: [...] }.",
      ],
    };
  }
  const valid: CommandAction[] = [];
  const errors: string[] = [];
  candidates.forEach((raw, i) => {
    const result = validateOne(raw, i);
    if (typeof result === "string") errors.push(result);
    else valid.push(result);
  });
  return { valid, errors };
}

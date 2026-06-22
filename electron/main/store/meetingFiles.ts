// Per-meeting Markdown file IO (right-pane Meetings list, end-of-day mirror).
//
// Writes the `meeting/YYYYMM/<created> <title>.md` files via the pure
// `serializeMeeting` (client/domain/meetingMarkdown.ts) over the `Blobs`
// abstraction. One-way: meetings are day-scoped and never read back into the
// list (cleared at EOD), so there is only a writer — the file is an Obsidian-
// facing export of the day's notes. A given day's meeting is written once (at
// EOD) to its creation-month-pinned key, so no stale-rename cleanup is needed.

import { serializeMeeting } from "../../../client/domain/meetingMarkdown";
import type { MeetingItem } from "../../../client/domain/types";
import type { Blobs } from "./blobs";
import type { Vault } from "./vault";

// Write a meeting's Markdown file.
export async function writeMeetingFile(
  blobs: Blobs,
  vault: Vault,
  meeting: MeetingItem,
): Promise<void> {
  await blobs.write(vault.meetingPath(meeting), serializeMeeting(meeting));
}

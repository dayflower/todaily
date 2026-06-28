import type { TodoItem } from "../domain/types";

// Seed rows may omit notes/logs/archivedAt/waitingSince/completedAt/droppedAt/due/createdAt;
// defaults filled below.
type Seed = Omit<
  TodoItem,
  | "notes"
  | "logs"
  | "archivedAt"
  | "waitingSince"
  | "completedAt"
  | "droppedAt"
  | "due"
  | "createdAt"
> &
  Partial<
    Pick<
      TodoItem,
      | "notes"
      | "logs"
      | "archivedAt"
      | "waitingSince"
      | "completedAt"
      | "droppedAt"
      | "due"
      | "createdAt"
    >
  >;

// Hand-authored dummy data spread across horizons and statuses so both the
// list and kanban views look "lived-in" when you open them.
const raw: Seed[] = [
  {
    id: "1",
    title: "Send back the manuscript review",
    description:
      "## Done when\n\n- [x] Comments on every chapter\n- [ ] Typo pass\n- [ ] Pinged the author on Slack",
    notes:
      "Notes\n\n- Author prefers inline comments over a summary doc.\n- See the [style guide](https://example.com).",
    logs: [
      {
        id: "c1",
        body: "Started on chapter 3 — looks solid so far.",
        createdAt: "2026-06-04T09:30:00+09:00",
      },
    ],
    status: "doing",
    horizon: "today",
    starred: true,
    urgent: false,
    important: false,
    size: "M",
    tags: ["work", "review"],
    parentId: null,
    updatedAt: "2026-06-04T09:12:00+09:00",
  },
  {
    id: "2",
    title: "File the expense report",
    description: "Collect the receipts and enter them into the expense system.",
    status: "inbox",
    horizon: "today",
    starred: false,
    urgent: false,
    important: false,
    size: "S",
    due: "end of the month",
    tags: ["admin"],
    parentId: null,
    updatedAt: "2026-06-04T08:40:00+09:00",
  },
  {
    id: "3",
    title: "Waiting on a reply from Acme",
    description:
      "Asked Tanaka at Acme to confirm the final quote. Move the contract forward once they reply.",
    status: "waiting",
    horizon: "today",
    starred: false,
    urgent: false,
    important: false,
    size: null,
    tags: ["work"],
    parentId: null,
    updatedAt: "2026-06-01T15:00:00+09:00",
  },
  {
    id: "4",
    title: "Write the design notes for feature X",
    description:
      "Draft the data model and API. Feels like it could be broken into sub-todos.",
    status: "inbox",
    horizon: "week",
    starred: true,
    urgent: false,
    important: false,
    size: "L",
    tags: ["work", "design"],
    parentId: null,
    updatedAt: "2026-06-03T11:20:00+09:00",
  },
  {
    id: "4a",
    title: "Decide the table schema",
    description: "",
    status: "inbox",
    horizon: "week",
    starred: false,
    urgent: false,
    important: false,
    size: "S",
    tags: [],
    parentId: "4",
    updatedAt: "2026-06-03T11:25:00+09:00",
  },
  {
    id: "4b",
    title: "List the endpoints",
    description: "",
    status: "inbox",
    horizon: "week",
    starred: false,
    urgent: false,
    important: false,
    size: "S",
    tags: [],
    parentId: "4",
    updatedAt: "2026-06-03T11:26:00+09:00",
  },
  {
    id: "5",
    title: "Put together the team weekly report",
    description: "Aggregate everyone's progress and share it with the manager.",
    status: "ongoing",
    horizon: "week",
    starred: false,
    urgent: false,
    important: false,
    size: "M",
    tags: ["work"],
    parentId: null,
    updatedAt: "2026-06-04T10:05:00+09:00",
  },
  {
    id: "6",
    title: "Schedule the design review",
    description:
      "Check everyone's availability and propose three candidate dates.",
    status: "waiting",
    horizon: "week",
    starred: false,
    urgent: false,
    important: false,
    size: "S",
    tags: ["coordination"],
    parentId: null,
    updatedAt: "2026-05-30T14:00:00+09:00",
  },
  {
    id: "7",
    title: 'Read "Designing Data-Intensive Applications"',
    description: "A bit at a time on weekends. Reading notes go in the Wiki.",
    status: "inbox",
    horizon: "someday",
    starred: false,
    urgent: false,
    important: false,
    size: "L",
    tags: ["learning"],
    parentId: null,
    updatedAt: "2026-05-20T20:00:00+09:00",
  },
  {
    id: "8",
    title: "Redesign the blog theme",
    description: "Getting tired of the current look. Someday.",
    status: "inbox",
    horizon: "someday",
    starred: false,
    urgent: false,
    important: false,
    size: "M",
    tags: ["personal"],
    parentId: null,
    updatedAt: "2026-05-12T22:00:00+09:00",
  },
  {
    id: "9",
    title: "Archive old repositories",
    description: "Tidy up and archive personal repos I no longer use.",
    status: "done",
    horizon: "today",
    starred: false,
    urgent: false,
    important: false,
    size: "S",
    tags: ["cleanup"],
    parentId: null,
    updatedAt: "2026-06-04T07:30:00+09:00",
  },
  {
    id: "10",
    title: "Book a dentist appointment",
    description: "Twice-a-year checkup.",
    status: "done",
    horizon: "week",
    starred: false,
    urgent: false,
    important: false,
    size: "S",
    tags: ["personal"],
    parentId: null,
    updatedAt: "2026-06-02T09:00:00+09:00",
  },
  // Already-archived rows so the Archived view isn't empty in the demo.
  {
    id: "11",
    title: "Renew the SSL certificate",
    description: "Done — archived after wrapping up.",
    status: "done",
    horizon: "archived",
    archivedAt: "2026-06-02T18:00:00+09:00",
    starred: false,
    urgent: false,
    important: false,
    size: "S",
    tags: ["ops"],
    parentId: null,
    createdAt: "2026-05-26T09:00:00+09:00",
    updatedAt: "2026-06-02T17:55:00+09:00",
  },
  {
    id: "12",
    title: "Submit Q1 tax documents",
    description: "Filed and confirmed. Kept for the record.",
    status: "done",
    horizon: "archived",
    archivedAt: "2026-05-28T11:00:00+09:00",
    starred: true,
    urgent: false,
    important: false,
    size: "M",
    tags: ["admin", "finance"],
    parentId: null,
    createdAt: "2026-04-15T08:30:00+09:00",
    updatedAt: "2026-05-28T10:40:00+09:00",
  },
];

export const seedItems: TodoItem[] = raw.map((r) => ({
  notes: "",
  logs: [],
  archivedAt: null,
  waitingSince: null,
  completedAt: null,
  droppedAt: null,
  due: null,
  // Default createdAt to updatedAt when a seed doesn't specify one.
  createdAt: r.updatedAt,
  ...r,
}));

// The authoritative, persisted TodoStore for `ipc` mode (SPEC#persistence). It runs in
// the Electron main process and is the single source of
// truth (SPEC#storage): the renderer's IpcStore (Phase 5) round-trips here.
//
// This class is a thin **facade** (Phase 4 #6): it owns the shared `StoreState`
// and `persist`, and composes three services over them —
//   - ItemService — the vault-independent in-memory mutations (items, the unified
//     log, dailyTasks, daily notes, the working-day session, undo);
//   - FileTreeService — the vault file tree (archived reads, daily-log existence,
//     Wiki page IO + tag scans), created only when a vault is configured;
//   - PipelineService — the cross-cutting end-of-day pipeline and archive-restore.
// Each TodoStore method below delegates to one of them; the cross-cutting ones
// (Wiki save/remove, tag search) orchestrate FileTreeService + ItemService here.
//
// Behavior intentionally mirrors client/store/memoryStore.ts — both run the same
// shared `curatedSystemEntries` (client/domain/events.ts), so "same behavior in
// every mode" holds.

import {
  tagsChanged,
  toItemSystemEntry,
  wikiStarEntry,
  wikiTagsEntry,
} from "../../client/domain/events";
import type {
  DailyTask,
  LogEntry,
  NewTodoItem,
  SystemLogEntry,
  TodoItem,
  WikiPage,
} from "../../client/domain/types";
import { now } from "../../client/domain/util";
import type {
  ArchivedRef,
  ExportSummary,
  SessionState,
  TagCount,
  TagSearchResult,
  TodoStore,
  WikiRef,
} from "../../client/store/types";
import type { Blobs } from "./blobs";
import type { FileStore, PersistedBlob } from "./fileStore";
import { FileTreeService } from "./fileTreeService";
import { ItemService } from "./itemService";
import { PipelineService } from "./pipelineService";
import {
  makePersist,
  makeStoreState,
  type Persist,
  type StoreState,
} from "./storeState";
import type { Vault } from "./vault";

export class TodoService implements TodoStore {
  private readonly state: StoreState;
  private readonly persist: Persist;
  private readonly items: ItemService;
  // Present only when a vault is configured; the null-vault fallbacks live here.
  private readonly fileTree: FileTreeService | null;
  private readonly pipeline: PipelineService;

  private constructor(
    private readonly file: FileStore,
    blob: PersistedBlob,
    // The Markdown file tree + its backend. Optional so non-Electron callers /
    // tests that don't exercise the file tree can omit them; when null, EOD file
    // mirroring is skipped. They travel together — both present or both null.
    vault: Vault | null = null,
    blobs: Blobs | null = null,
  ) {
    this.state = makeStoreState(blob);
    this.persist = makePersist(file, this.state);
    this.items = new ItemService(this.state, this.persist);
    this.fileTree = vault && blobs ? new FileTreeService(blobs, vault) : null;
    this.pipeline = new PipelineService(
      this.state,
      this.persist,
      blobs,
      vault,
      this.items,
    );
  }

  // The file tree, or throw for a write path that cannot silently succeed
  // without a vault (read paths degrade to empty / null instead). In `ipc` /
  // `http` modes a vault is always configured, so this only trips in
  // misconfigured test wiring.
  private requireFileTree(op: string): FileTreeService {
    if (!this.fileTree) throw new Error(`TodoService.${op}: no vault`);
    return this.fileTree;
  }

  // Load the persisted blob into a fresh service. The unified `logs[]` orders by
  // insertion + a stable sort, so no numeric ordinal seeding is needed. `vault`
  // and `blobs` (the file-tree backend) are passed together or not at all.
  static async open(
    file: FileStore,
    vault?: Vault,
    blobs?: Blobs,
  ): Promise<TodoService> {
    const blob = await file.load();
    return new TodoService(file, blob, vault ?? null, blobs ?? null);
  }

  // --- Items ---------------------------------------------------------------

  list(): Promise<TodoItem[]> {
    return this.items.list();
  }

  get(id: string): Promise<TodoItem | null> {
    return this.items.get(id);
  }

  create(input: NewTodoItem): Promise<TodoItem> {
    return this.items.create(input);
  }

  update(id: string, patch: Partial<TodoItem>): Promise<TodoItem> {
    return this.items.update(id, patch);
  }

  remove(id: string): Promise<void> {
    return this.items.remove(id);
  }

  reorder(orderedIds: string[]): Promise<void> {
    return this.items.reorder(orderedIds);
  }

  // --- Activity log --------------------------------------------------------

  timeline(): Promise<LogEntry[]> {
    return this.items.timeline();
  }

  appendLog(body: string): Promise<LogEntry> {
    return this.items.appendLog(body);
  }

  logCommandRun(message: string): Promise<void> {
    return this.items.logCommandRun(message);
  }

  editLog(id: string, body: string): Promise<LogEntry> {
    return this.items.editLog(id, body);
  }

  removeLog(id: string): Promise<void> {
    return this.items.removeLog(id);
  }

  setLogImportant(id: string, important: boolean): Promise<LogEntry> {
    return this.items.setLogImportant(id, important);
  }

  setLogReplyImportant(
    parentId: string,
    replyId: string,
    important: boolean,
  ): Promise<LogEntry> {
    return this.items.setLogReplyImportant(parentId, replyId, important);
  }

  appendLogReply(parentId: string, body: string): Promise<LogEntry> {
    return this.items.appendLogReply(parentId, body);
  }

  editLogReply(
    parentId: string,
    replyId: string,
    body: string,
  ): Promise<LogEntry> {
    return this.items.editLogReply(parentId, replyId, body);
  }

  removeLogReply(parentId: string, replyId: string): Promise<void> {
    return this.items.removeLogReply(parentId, replyId);
  }

  // --- DailyTasks ------------------------------------------------------------

  listDailyTasks(): Promise<DailyTask[]> {
    return this.items.listDailyTasks();
  }

  getDailyTask(id: string): Promise<DailyTask | null> {
    return this.items.getDailyTask(id);
  }

  addDailyTasks(titles: string[]): Promise<DailyTask[]> {
    return this.items.addDailyTasks(titles);
  }

  updateDailyTask(id: string, patch: Partial<DailyTask>): Promise<DailyTask> {
    return this.items.updateDailyTask(id, patch);
  }

  removeDailyTask(id: string): Promise<void> {
    return this.items.removeDailyTask(id);
  }

  promoteDailyTask(id: string): Promise<TodoItem> {
    return this.items.promoteDailyTask(id);
  }

  reorderDailyTasks(orderedIds: string[]): Promise<void> {
    return this.items.reorderDailyTasks(orderedIds);
  }

  // --- Working-day session -------------------------------------------------

  startDay(): Promise<string | null> {
    return this.items.startDay();
  }

  getSessionState(): Promise<SessionState> {
    return this.items.getSessionState();
  }

  async dailyLogExists(): Promise<boolean> {
    return this.fileTree ? this.fileTree.dailyLogExists() : false;
  }

  // --- End-of-day + undo ---------------------------------------------------

  endOfDay(): Promise<ExportSummary | null> {
    return this.pipeline.endOfDay();
  }

  undoEndOfDay(): Promise<boolean> {
    return this.items.undoEndOfDay();
  }

  // --- Archived items (file tree) ------------------------------------------

  async archivedRefs(): Promise<ArchivedRef[]> {
    return this.fileTree ? this.fileTree.archivedRefs() : [];
  }

  async getArchived(id: string): Promise<TodoItem | null> {
    return this.fileTree ? this.fileTree.getArchived(id) : null;
  }

  restore(id: string): Promise<TodoItem> {
    return this.pipeline.restore(id);
  }

  // --- Daily notes ---------------------------------------------------------

  getDailyNotes(): Promise<string> {
    return this.items.getDailyNotes();
  }

  saveDailyNotes(body: string): Promise<string> {
    return this.items.saveDailyNotes(body);
  }

  // --- Standalone Wiki pages (file tree + in-memory milestones) ------------
  //
  // The page file is owned by FileTreeService; a first create / a real delete
  // additionally records a one-time milestone in the day's log via ItemService.

  async getWiki(name: string): Promise<WikiPage | null> {
    return this.fileTree ? this.fileTree.getWiki(name) : null;
  }

  async saveWiki(page: WikiPage): Promise<WikiPage> {
    const fileTree = this.requireFileTree("saveWiki");
    // Diff tags / starred against the page on disk so each change dual-writes a
    // milestone: the lighter twins are embedded in the page's own `logs[]` before
    // the file is written (durable), and the full entries are pushed to the
    // Timeline after (SPEC#timeline). A brand-new page logs only `wiki.created`,
    // below (prev is null, so no diff entries).
    const prev = await fileTree.getWiki(page.name);
    const entries: SystemLogEntry[] = [];
    if (prev) {
      if (tagsChanged(prev.tags, page.tags))
        entries.push(wikiTagsEntry(page.name, page.tags, now()));
      if (Boolean(prev.starred) !== Boolean(page.starred))
        entries.push(wikiStarEntry(page.name, page.starred === true, now()));
    }
    const toWrite = entries.length
      ? { ...page, logs: [...page.logs, ...entries.map(toItemSystemEntry)] }
      : page;
    const { existed, saved } = await fileTree.writeWiki(toWrite);
    if (!existed) this.items.logWikiCreated(page.name);
    else for (const e of entries) this.items.pushSystemLog(e);
    return saved;
  }

  async listWiki(): Promise<WikiRef[]> {
    return this.fileTree ? this.fileTree.listWiki() : [];
  }

  // Cross-cutting tag search (SPEC#tags): in-memory matches (active items, the
  // day's daily tasks + logs) merged with the wiki file scan. `includeWiki: false`
  // drops the wiki scan — the S3 mode passes it because that scan would GET every
  // wiki object on each query; the in-memory matches, which cost no IO, are kept.
  async searchTag(
    tag: string,
    opts: { includeWiki?: boolean } = {},
  ): Promise<TagSearchResult> {
    const useWiki = opts.includeWiki ?? true;
    const wiki =
      useWiki && this.fileTree ? await this.fileTree.searchWikiByTag(tag) : [];
    return this.items.searchTag(tag, wiki);
  }

  // Every distinct tag with its count (SPEC#tags), backing the Tags index. Same
  // sources as `searchTag`, with the wiki tag lists folded into the aggregation;
  // `includeWiki: false` drops the wiki scan (see `searchTag`).
  async listTags(opts: { includeWiki?: boolean } = {}): Promise<TagCount[]> {
    const useWiki = opts.includeWiki ?? true;
    const extra =
      useWiki && this.fileTree ? await this.fileTree.collectWikiTags() : [];
    return this.items.listTags(extra);
  }

  async renameWiki(from: string, page: WikiPage): Promise<WikiPage> {
    return this.requireFileTree("renameWiki").renameWiki(from, page);
  }

  async removeWiki(name: string): Promise<void> {
    const existed = await this.requireFileTree("removeWiki").deleteWiki(name);
    if (existed) this.items.logWikiDeleted(name);
  }

  // Flush any pending debounced write (call on app quit).
  flush(): Promise<void> {
    return this.file.flush();
  }
}

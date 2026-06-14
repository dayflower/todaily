// The authoritative, persisted TodoStore for `ipc` mode (PLAN-ELECTRON Phase 4,
// SPEC §6). It runs in the Electron main process and is the single source of
// truth (SPEC §4.4): the renderer's IpcStore (Phase 5) round-trips here.
//
// This class is a thin **facade** (Phase 4 #6): it owns the shared `StoreState`
// and `persist`, and composes three services over them —
//   - ItemService — the vault-independent in-memory mutations (items, the unified
//     log, meetings, daily notes, the working-day session, undo);
//   - FileTreeService — the vault file tree (archived reads, daily-log existence,
//     Wiki page IO + tag scans), created only when a vault is configured;
//   - PipelineService — the cross-cutting end-of-day pipeline and archive-restore.
// Each TodoStore method below delegates to one of them; the cross-cutting ones
// (Wiki save/remove, tag search) orchestrate FileTreeService + ItemService here.
//
// Behavior intentionally mirrors client/store/memoryStore.ts — both run the same
// shared `curatedSystemEntries` (client/domain/events.ts), so "same behavior in
// every mode" holds.

import type {
  LogEntry,
  MeetingItem,
  NewTaskItem,
  TaskItem,
  WikiPage,
} from "../../../client/domain/types";
import type {
  ArchivedRef,
  ExportSummary,
  SessionState,
  TagCount,
  TagSearchResult,
  TodoStore,
  WikiRef,
} from "../../../client/store/types";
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
    // The Markdown file tree (PLAN-FILE-STORAGE). Optional so non-Electron
    // callers / tests that don't exercise the file tree can omit it; when null,
    // EOD file mirroring is skipped.
    vault: Vault | null = null,
  ) {
    this.state = makeStoreState(blob);
    this.persist = makePersist(file, this.state);
    this.items = new ItemService(this.state, this.persist);
    this.fileTree = vault ? new FileTreeService(vault) : null;
    this.pipeline = new PipelineService(
      this.state,
      this.persist,
      vault,
      this.items,
    );
  }

  // Load the persisted blob into a fresh service. The unified `logs[]` orders by
  // insertion + a stable sort, so no numeric ordinal seeding is needed
  // (PLAN-UNIFIED-LOG §1).
  static async open(file: FileStore, vault?: Vault): Promise<TodoService> {
    const blob = await file.load();
    return new TodoService(file, blob, vault ?? null);
  }

  // --- Items ---------------------------------------------------------------

  list(): Promise<TaskItem[]> {
    return this.items.list();
  }

  get(id: string): Promise<TaskItem | null> {
    return this.items.get(id);
  }

  create(input: NewTaskItem): Promise<TaskItem> {
    return this.items.create(input);
  }

  update(id: string, patch: Partial<TaskItem>): Promise<TaskItem> {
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

  editLog(id: string, body: string): Promise<LogEntry> {
    return this.items.editLog(id, body);
  }

  removeLog(id: string): Promise<void> {
    return this.items.removeLog(id);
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

  // --- Meetings ------------------------------------------------------------

  listMeetings(): Promise<MeetingItem[]> {
    return this.items.listMeetings();
  }

  getMeeting(id: string): Promise<MeetingItem | null> {
    return this.items.getMeeting(id);
  }

  addMeetings(titles: string[]): Promise<MeetingItem[]> {
    return this.items.addMeetings(titles);
  }

  updateMeeting(id: string, patch: Partial<MeetingItem>): Promise<MeetingItem> {
    return this.items.updateMeeting(id, patch);
  }

  removeMeeting(id: string): Promise<void> {
    return this.items.removeMeeting(id);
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

  // Clear the day's streams without a file export (the no-vault path / tests).
  clearDay(): void {
    this.items.clearDay();
  }

  canUndoEndOfDay(): boolean {
    return this.items.canUndoEndOfDay();
  }

  undoEndOfDay(): Promise<boolean> {
    return this.items.undoEndOfDay();
  }

  // --- Archived items (file tree) ------------------------------------------

  async archivedRefs(): Promise<ArchivedRef[]> {
    return this.fileTree ? this.fileTree.archivedRefs() : [];
  }

  async getArchived(id: string): Promise<TaskItem | null> {
    return this.fileTree ? this.fileTree.getArchived(id) : null;
  }

  restore(id: string): Promise<TaskItem> {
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
    if (!this.fileTree) throw new Error("TodoService.saveWiki: no vault");
    const { existed, saved } = await this.fileTree.writeWiki(page);
    if (!existed) this.items.logWikiCreated(page.name);
    return saved;
  }

  async listWiki(): Promise<WikiRef[]> {
    return this.fileTree ? this.fileTree.listWiki() : [];
  }

  // Cross-cutting tag search (SPEC §6.8): in-memory matches (active items, the
  // day's meetings + logs) merged with the wiki file scan.
  async searchTag(tag: string): Promise<TagSearchResult> {
    const wiki = this.fileTree ? await this.fileTree.searchWikiByTag(tag) : [];
    return this.items.searchTag(tag, wiki);
  }

  // Every distinct tag with its count (SPEC §6.8), backing the Tags index. Same
  // sources as `searchTag`, with the wiki tag lists folded into the aggregation.
  async listTags(): Promise<TagCount[]> {
    const extra = this.fileTree ? await this.fileTree.collectWikiTags() : [];
    return this.items.listTags(extra);
  }

  async renameWiki(from: string, page: WikiPage): Promise<WikiPage> {
    if (!this.fileTree) throw new Error("TodoService.renameWiki: no vault");
    return this.fileTree.renameWiki(from, page);
  }

  async removeWiki(name: string): Promise<void> {
    if (!this.fileTree) return;
    const existed = await this.fileTree.deleteWiki(name);
    if (existed) this.items.logWikiDeleted(name);
  }

  // Flush any pending debounced write (call on app quit).
  flush(): Promise<void> {
    return this.file.flush();
  }
}

// Build the dispatch context for the Node local server from environment
// variables. Reuses the Electron-free
// persistence services unchanged; only the configuration source differs (env
// vars instead of app.getPath + a folder picker) and which `Blobs` backend the
// store writes through.
//
// Common:
//   TODAILY_STORAGE_BACKEND  "fs" (default) | "s3"
//   TODAILY_DATA_DIR         where data.json + settings.json live (fs default ./.todaily-data)
//   TODAILY_COMMANDS_DIR     slash-command scripts directory (default unset = off)
//   TODAILY_WRITE_DEBOUNCE_MS  data.json write debounce (default 300 fs / 2000 s3)
//
// fs backend (TODAILY_STORAGE_BACKEND=fs):
//   TODAILY_VAULT_ROOT       the Markdown file tree root (default <dataDir>/vault)
//
// s3 backend (TODAILY_STORAGE_BACKEND=s3): data.json + the vault are objects in
// one bucket. The wiki tag scan and vault-path slash commands are dropped (the
// `storageMode: "s3"` gate in dispatch.ts).
//   TODAILY_S3_BUCKET        (required) bucket name
//   TODAILY_S3_REGION        region (or rely on AWS_REGION / the SDK default)
//   TODAILY_S3_ENDPOINT      custom endpoint for MinIO / R2 / etc. (omit for AWS)
//   TODAILY_S3_FORCE_PATH_STYLE  "true" for MinIO-style path URLs
//   TODAILY_S3_PREFIX        key prefix inside the bucket (default "")
//   TODAILY_S3_ACCESS_KEY_ID / TODAILY_S3_SECRET_ACCESS_KEY
//                            explicit credentials (omit to use the AWS chain)

import { join, resolve } from "node:path";
import type { DispatchContext, StorageMode } from "../backend/dispatch";
import type { Blobs } from "../backend/store/blobs";
import { FsBlobs } from "../backend/store/blobs";
import { FileStore } from "../backend/store/fileStore";
import { TodoService } from "../backend/store/service";
import { Vault } from "../backend/store/vault";
import { resolveSplit } from "../client/lib/splitGranularity";
import { EnvSettings } from "./envSettings";

// What each backend resolves to: the two `Blobs` roots (data.json + the vault),
// the write debounce, the display path for the vault (read-only in Settings),
// and the storage mode the dispatch gates key on.
interface Backend {
  mode: StorageMode;
  dataBlobs: Blobs;
  vaultBlobs: Blobs;
  vaultLabel: string;
  debounceMs: number;
}

// Local filesystem: data.json under dataDir, the Markdown tree under vaultRoot.
function fsBackend(dataDir: string): Backend {
  const vaultRoot = resolve(
    process.env.TODAILY_VAULT_ROOT ?? join(dataDir, "vault"),
  );
  return {
    mode: "fs",
    dataBlobs: new FsBlobs(dataDir),
    vaultBlobs: new FsBlobs(vaultRoot),
    vaultLabel: vaultRoot,
    debounceMs: 300,
  };
}

// S3-compatible: data.json + the vault as objects in one bucket, namespaced by a
// shared prefix (vault keys get an extra "vault/" so they never collide with
// data.json). The SDK is imported here, lazily, so the fs backend never loads it.
async function s3Backend(): Promise<Backend> {
  const bucket = process.env.TODAILY_S3_BUCKET;
  if (!bucket) {
    throw new Error(
      "TODAILY_STORAGE_BACKEND=s3 requires TODAILY_S3_BUCKET to be set.",
    );
  }
  const rawPrefix = process.env.TODAILY_S3_PREFIX ?? "";
  const base =
    rawPrefix && !rawPrefix.endsWith("/") ? `${rawPrefix}/` : rawPrefix;

  // Lazy import keeps `@aws-sdk/client-s3` out of the fs-mode runtime entirely.
  const { AwsS3ObjectStore } = await import("./awsS3");
  const { ObjectStoreBlobs } = await import(
    "../backend/store/objectStoreBlobs"
  );
  const store = new AwsS3ObjectStore({
    bucket,
    region: process.env.TODAILY_S3_REGION,
    endpoint: process.env.TODAILY_S3_ENDPOINT,
    forcePathStyle: process.env.TODAILY_S3_FORCE_PATH_STYLE === "true",
    accessKeyId: process.env.TODAILY_S3_ACCESS_KEY_ID,
    secretAccessKey: process.env.TODAILY_S3_SECRET_ACCESS_KEY,
  });
  const vaultBlobs = new ObjectStoreBlobs(store, `${base}vault/`);
  return {
    mode: "s3",
    dataBlobs: new ObjectStoreBlobs(store, base),
    vaultBlobs,
    vaultLabel: vaultBlobs.label,
    // Coarser default: writes are object PUTs, so collapse bursts harder.
    debounceMs: 2000,
  };
}

export async function createContext(): Promise<DispatchContext> {
  const dataDir = resolve(process.env.TODAILY_DATA_DIR ?? ".todaily-data");
  const commandsDir = process.env.TODAILY_COMMANDS_DIR
    ? resolve(process.env.TODAILY_COMMANDS_DIR)
    : null;

  const backend =
    process.env.TODAILY_STORAGE_BACKEND === "s3"
      ? await s3Backend()
      : fsBackend(dataDir);

  const debounceMs = process.env.TODAILY_WRITE_DEBOUNCE_MS
    ? Number(process.env.TODAILY_WRITE_DEBOUNCE_MS)
    : backend.debounceMs;

  // The env paths are authoritative and re-applied on every load, so the
  // persisted defaults leave them null rather than baking in a path that would
  // read as stale if an env var later changes. The vault label is shown
  // read-only in Settings (an "s3://…" string in S3 mode).
  const settings = new EnvSettings(
    join(dataDir, "settings.json"),
    backend.vaultLabel,
    commandsDir,
    {
      vaultRoot: null,
      enterToSend: true,
      hintBar: true,
      todoSplit: "month",
      dailySplit: "month",
    },
  );

  // settings.json always lives on the local filesystem (renderer preferences);
  // only the data blob + vault follow the selected backend. The date-folder
  // layout is bound once here (a change takes effect on the next launch).
  const loaded = await settings.load();
  const fileStore = new FileStore(backend.dataBlobs, "data.json", debounceMs);
  const vault = new Vault({
    todo: resolveSplit(loaded.todoSplit),
    daily: resolveSplit(loaded.dailySplit),
  });
  const service = await TodoService.open(fileStore, vault, backend.vaultBlobs);

  console.log(
    `[todaily] http server store ready (${(await service.list()).length} items); ` +
      `backend ${backend.mode}; vault ${backend.vaultBlobs.label}`,
  );

  return { service, settings, storageMode: backend.mode };
}

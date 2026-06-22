// `@aws-sdk/client-s3` implementation of the `ObjectStore` seam.
//
// THE ONLY file that imports the AWS SDK. Everything above it talks to the
// SDK-agnostic `ObjectStore` interface (electron/main/store/objectStore.ts) via
// `ObjectStoreBlobs`, so a different client (a fork, MinIO's own SDK, a fake) is a
// sibling of this file, not a rewrite.
//
// It lives under server/ (not electron/main/store/, where the backend-neutral
// store layer lives) because only the Node server ever selects an object-store
// backend — the Electron app always persists to the local filesystem. Same split
// as SettingsApi (electron/) vs its server-only EnvSettings impl (server/).
// server/context.ts dynamically imports it only in S3 mode, so filesystem-mode
// deployments never load the SDK.
//
// MinIO / other S3-compatibles: set `endpoint` + `forcePathStyle: true`.
// Credentials fall through to the AWS default provider chain (env / shared
// config / IAM role) when not given explicitly.

import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import type {
  ObjectEntry,
  ObjectMeta,
  ObjectStore,
} from "../electron/main/store/objectStore";

export interface AwsS3Config {
  bucket: string;
  region?: string;
  // Custom endpoint for S3-compatible stores (MinIO, R2, …). Omit for AWS S3.
  endpoint?: string;
  // Required for MinIO and most non-AWS endpoints (path-style URLs).
  forcePathStyle?: boolean;
  // Explicit credentials; omit to use the AWS default provider chain.
  accessKeyId?: string;
  secretAccessKey?: string;
}

// True when an SDK error means "the object/key isn't there" — GetObject throws
// NoSuchKey, HeadObject throws NotFound, and both carry a 404. Mapped to a null
// result so callers match the absent-is-soft contract of `Blobs`/`ObjectStore`.
function isNotFound(err: unknown): boolean {
  const e = err as { name?: string; $metadata?: { httpStatusCode?: number } };
  return (
    e?.name === "NoSuchKey" ||
    e?.name === "NotFound" ||
    e?.$metadata?.httpStatusCode === 404
  );
}

export class AwsS3ObjectStore implements ObjectStore {
  private readonly client: S3Client;
  private readonly bucket: string;
  readonly label: string;

  constructor(cfg: AwsS3Config) {
    this.bucket = cfg.bucket;
    this.label = `s3://${cfg.bucket}`;
    this.client = new S3Client({
      region: cfg.region,
      endpoint: cfg.endpoint,
      forcePathStyle: cfg.forcePathStyle,
      credentials:
        cfg.accessKeyId && cfg.secretAccessKey
          ? {
              accessKeyId: cfg.accessKeyId,
              secretAccessKey: cfg.secretAccessKey,
            }
          : undefined,
    });
  }

  async getText(key: string): Promise<string | null> {
    try {
      const res = await this.client.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: key }),
      );
      // `Body` is always present on a successful GET; transformToString streams
      // it fully into a UTF-8 string.
      return (await res.Body?.transformToString("utf8")) ?? "";
    } catch (err) {
      if (isNotFound(err)) return null;
      throw err;
    }
  }

  async putText(key: string, data: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: data,
        ContentType: "text/markdown; charset=utf-8",
      }),
    );
  }

  async delete(key: string): Promise<void> {
    // S3 DeleteObject is idempotent — no error when the key is absent.
    await this.client.send(
      new DeleteObjectCommand({ Bucket: this.bucket, Key: key }),
    );
  }

  async head(key: string): Promise<ObjectMeta | null> {
    try {
      const res = await this.client.send(
        new HeadObjectCommand({ Bucket: this.bucket, Key: key }),
      );
      return {
        mtime: res.LastModified ?? new Date(0),
        etag: res.ETag ?? null,
      };
    } catch (err) {
      if (isNotFound(err)) return null;
      throw err;
    }
  }

  async list(prefix: string): Promise<ObjectEntry[]> {
    const out: ObjectEntry[] = [];
    let token: string | undefined;
    // Paginate: ListObjectsV2 caps each page at 1000 keys.
    do {
      const res = await this.client.send(
        new ListObjectsV2Command({
          Bucket: this.bucket,
          Prefix: prefix,
          ContinuationToken: token,
        }),
      );
      for (const obj of res.Contents ?? []) {
        if (obj.Key) {
          out.push({ key: obj.Key, mtime: obj.LastModified ?? new Date(0) });
        }
      }
      token = res.IsTruncated ? res.NextContinuationToken : undefined;
    } while (token);
    return out;
  }
}

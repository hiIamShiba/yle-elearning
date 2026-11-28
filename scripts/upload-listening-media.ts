/**
 * Idempotent operator CLI for uploading prepared B1 Listening audio & Part 1 images to R2
 * and registering ready rows in `media_assets`.
 *
 * Run via:
 *   node --import ./scripts/content-loader.mjs --env-file-if-exists=.env.local scripts/upload-listening-media.ts --actor <teacher-or-admin-uuid> [--dry-run]
 */
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
// @ts-expect-error TS5097: required for the native Node entry point
import { getPublicEnv, getServerEnv } from "../src/lib/env.ts";
// @ts-expect-error TS5097: required for the native Node entry point
import { MAX_IMAGE_UPLOAD_BYTES, MAX_UPLOAD_BYTES } from "../src/lib/media/limits.ts";
// @ts-expect-error TS5097: required for the native Node entry point
import { isAllowedAudioMimeType, isAllowedImageMimeType } from "../src/lib/media/mime.ts";
// @ts-expect-error TS5097: required for the native Node entry point
import { isSafeStorageKey } from "../src/features/exercises/contracts/schemas.ts";
import type { Database } from "../src/lib/supabase/database.types";

const DEFAULT_MANIFEST_PATH = "data/working/listening/media-manifest.json";

export const manifestEntrySchema = z.object({
  objectKey: z.string().trim().min(1).max(512).refine(isSafeStorageKey, "Invalid object key."),
  assetKind: z.enum(["audio", "image"]),
  mimeType: z.string().trim().min(1),
  localPath: z.string().trim().min(1),
  sizeBytes: z.number().int().positive(),
  durationMs: z.number().int().positive().nullable(),
  exerciseSlug: z.string().trim().min(1),
  partKey: z.string().trim().min(1),
  itemStableKey: z.string().trim().min(1).optional(),
  slotKey: z.string().trim().min(1).optional(),
  sourceId: z.string().trim().min(1),
});

export const mediaManifestSchema = z.object({
  assets: z.array(manifestEntrySchema).min(1),
});

export type ListeningManifestEntry = z.infer<typeof manifestEntrySchema>;

export function assertListeningMediaWithinLimits(entries: ListeningManifestEntry[]): void {
  const seenKeys = new Set<string>();
  for (const entry of entries) {
    if (seenKeys.has(entry.objectKey)) {
      throw new Error(`Duplicate manifest objectKey: ${entry.objectKey}`);
    }
    seenKeys.add(entry.objectKey);

    if (entry.assetKind === "audio") {
      if (!isAllowedAudioMimeType(entry.mimeType)) {
        throw new Error(`Unsupported audio MIME type ${entry.mimeType} for ${entry.objectKey}`);
      }
      if (entry.sizeBytes > MAX_UPLOAD_BYTES) {
        throw new Error(
          `Audio ${entry.sourceId} (${entry.objectKey}) exceeds ${MAX_UPLOAD_BYTES} bytes (${entry.sizeBytes} bytes).`,
        );
      }
      if (!entry.durationMs || entry.durationMs <= 0) {
        throw new Error(`Audio ${entry.sourceId} (${entry.objectKey}) is missing a positive durationMs.`);
      }
    } else {
      if (!isAllowedImageMimeType(entry.mimeType)) {
        throw new Error(`Unsupported image MIME type ${entry.mimeType} for ${entry.objectKey}`);
      }
      if (entry.sizeBytes > MAX_IMAGE_UPLOAD_BYTES) {
        throw new Error(
          `Image ${entry.objectKey} exceeds ${MAX_IMAGE_UPLOAD_BYTES} bytes (${entry.sizeBytes} bytes).`,
        );
      }
    }
  }
}

export function parseUploadListeningArguments(args: string[]) {
  let manifestPath = DEFAULT_MANIFEST_PATH;
  let actorId: string | undefined;
  let dryRun = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--actor") {
      const next = args[++i];
      if (!next) throw new Error("--actor requires a UUID.");
      actorId = z.uuid().parse(next);
    } else if (!arg.startsWith("--") && manifestPath === DEFAULT_MANIFEST_PATH) {
      manifestPath = arg;
    } else {
      throw new Error(
        "Usage: upload-listening-media.ts [manifest.json] --actor <teacher-or-admin-uuid> [--dry-run]",
      );
    }
  }

  if (!dryRun && !actorId) {
    throw new Error("--actor <teacher-or-admin-uuid> is required unless --dry-run is set.");
  }

  return { manifestPath, actorId, dryRun };
}

export interface MediaUploadAdapter {
  readBytes(localPath: string): Promise<Buffer>;
  headObject(key: string): Promise<{ sizeBytes: number; sha256?: string } | null>;
  putObject(key: string, body: Buffer, mimeType: string, sha256: string): Promise<void>;
  upsertReadyAsset(input: {
    objectKey: string;
    assetKind: "audio" | "image";
    mimeType: string;
    sizeBytes: number;
    durationMs: number | null;
    actorId: string;
  }): Promise<void>;
}

export async function uploadListeningMedia(
  adapter: MediaUploadAdapter,
  entries: ListeningManifestEntry[],
  options: { actorId?: string; dryRun?: boolean },
) {
  assertListeningMediaWithinLimits(entries);

  let uploaded = 0;
  let skippedExisting = 0;
  let registered = 0;

  for (const entry of entries) {
    if (options.dryRun) {
      skippedExisting += 1;
      continue;
    }

    const bytes = await adapter.readBytes(entry.localPath);
    if (bytes.byteLength !== entry.sizeBytes) {
      throw new Error(
        `File size mismatch for ${entry.localPath}: expected ${entry.sizeBytes} bytes, read ${bytes.byteLength} bytes.`,
      );
    }
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const existing = await adapter.headObject(entry.objectKey);
    if (existing && existing.sizeBytes === bytes.byteLength && existing.sha256 === sha256) {
      skippedExisting += 1;
    } else {
      await adapter.putObject(entry.objectKey, bytes, entry.mimeType, sha256);
      uploaded += 1;
    }

    await adapter.upsertReadyAsset({
      objectKey: entry.objectKey,
      assetKind: entry.assetKind,
      mimeType: entry.mimeType,
      sizeBytes: bytes.byteLength,
      durationMs: entry.durationMs,
      actorId: options.actorId!,
    });
    registered += 1;
  }

  return { total: entries.length, uploaded, skippedExisting, registered, dryRun: Boolean(options.dryRun) };
}

function createRealAdapter(db: SupabaseClient<Database>, r2: S3Client, bucket: string): MediaUploadAdapter {
  return {
    async readBytes(localPath) {
      return readFile(resolve(process.cwd(), localPath));
    },
    async headObject(key) {
      try {
        const res = await r2.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
        return { sizeBytes: res.ContentLength ?? 0, sha256: res.Metadata?.sha256 };
      } catch (err) {
        if (err && typeof err === "object" && "$metadata" in err && (err.$metadata as { httpStatusCode?: number }).httpStatusCode === 404) {
          return null;
        }
        throw err;
      }
    },
    async putObject(key, body, mimeType, sha256) {
      await r2.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: body,
          ContentType: mimeType,
          Metadata: { sha256 },
        }),
      );
    },
    async upsertReadyAsset(input) {
      const existing = await db
        .from("media_assets")
        .select("id")
        .eq("object_key", input.objectKey)
        .maybeSingle();
      if (existing.error) throw existing.error;

      if (existing.data) {
        const upd = await db
          .from("media_assets")
          .update({
            provider: "r2",
            asset_kind: input.assetKind,
            mime_type: input.mimeType,
            size_bytes: input.sizeBytes,
            duration_ms: input.durationMs,
            upload_state: "ready",
            created_by: input.actorId,
          })
          .eq("id", existing.data.id);
        if (upd.error) throw upd.error;
        return;
      }

      const ins = await db.from("media_assets").insert({
        provider: "r2",
        object_key: input.objectKey,
        asset_kind: input.assetKind,
        mime_type: input.mimeType,
        size_bytes: input.sizeBytes,
        duration_ms: input.durationMs,
        upload_state: "ready",
        created_by: input.actorId,
      });
      if (ins.error) throw ins.error;
    },
  };
}

async function main() {
  const options = parseUploadListeningArguments(process.argv.slice(2));
  const raw = JSON.parse((await readFile(resolve(process.cwd(), options.manifestPath), "utf8")).replace(/^\uFEFF/, ""));
  const manifest = mediaManifestSchema.parse(raw);

  if (options.dryRun) {
    const res = await uploadListeningMedia(
      {
        async readBytes() {
          return Buffer.alloc(0);
        },
        async headObject() {
          return null;
        },
        async putObject() {},
        async upsertReadyAsset() {},
      },
      manifest.assets,
      { dryRun: true },
    );
    console.log(`Dry run verified ${res.total} media entries (within size and MIME limits).`);
    return;
  }

  const pub = getPublicEnv();
  const env = getServerEnv();
  const db = createClient<Database>(pub.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const actor = await db.from("profiles").select("id, role").eq("id", options.actorId!).maybeSingle();
  if (actor.error || !actor.data || !["teacher", "admin"].includes(actor.data.role)) {
    throw new Error("Actor must be an existing teacher or admin profile.");
  }

  const r2 = new S3Client({
    region: "auto",
    endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: env.R2_ACCESS_KEY_ID,
      secretAccessKey: env.R2_SECRET_ACCESS_KEY,
    },
  });

  const summary = await uploadListeningMedia(createRealAdapter(db, r2, env.R2_BUCKET_NAME), manifest.assets, {
    actorId: options.actorId,
    dryRun: false,
  });
  console.log(
    `Listening media sync complete: total=${summary.total}, uploaded=${summary.uploaded}, skippedExisting=${summary.skippedExisting}, registered=${summary.registered}.`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}

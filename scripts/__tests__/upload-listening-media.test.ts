import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  assertListeningMediaWithinLimits,
  parseUploadListeningArguments,
  uploadListeningMedia,
  type ListeningManifestEntry,
  type MediaUploadAdapter,
} from "../upload-listening-media";

function makeEntry(overrides: Partial<ListeningManifestEntry> = {}): ListeningManifestEntry {
  return {
    objectKey: "courses/b1-preliminary/LISTENING/listening-test-01/audio/11111111-1111-5111-8111-111111111111.mp3",
    assetKind: "audio",
    mimeType: "audio/mpeg",
    localPath: "data/raw/listening/audio/PET Trainer/Test 1 - Part 1.mp3",
    sizeBytes: 12,
    durationMs: 300000,
    exerciseSlug: "listening-test-01",
    partKey: "part-1",
    sourceId: "A11",
    ...overrides,
  };
}

describe("upload-listening-media", () => {
  it("validates CLI arguments and requires --actor unless --dry-run", () => {
    expect(() => parseUploadListeningArguments([])).toThrow(/--actor/);
    expect(parseUploadListeningArguments(["--dry-run"]).dryRun).toBe(true);
    const parsed = parseUploadListeningArguments([
      "custom/manifest.json",
      "--actor",
      "11111111-1111-4111-8111-111111111111",
    ]);
    expect(parsed.manifestPath).toBe("custom/manifest.json");
    expect(parsed.actorId).toBe("11111111-1111-4111-8111-111111111111");
  });

  it("rejects audio files exceeding the 10 MiB limit and duplicate object keys", () => {
    expect(() =>
      assertListeningMediaWithinLimits([makeEntry({ sizeBytes: 10 * 1024 * 1024 + 1 })]),
    ).toThrow(/exceeds/);

    expect(() =>
      assertListeningMediaWithinLimits([makeEntry(), makeEntry()]),
    ).toThrow(/Duplicate manifest objectKey/);
  });

  it("uploads missing/changed assets and skips matching R2 objects idempotently", async () => {
    const audioBytes = Buffer.from("fake-mp3-data");
    const audioSha = createHash("sha256").update(audioBytes).digest("hex");
    const imgBytes = Buffer.from("png-bytes");

    const entries: ListeningManifestEntry[] = [
      makeEntry({ localPath: "a.mp3", sizeBytes: audioBytes.byteLength }),
      makeEntry({
        objectKey: "courses/b1-preliminary/LISTENING/listening-test-01/images/22222222-2222-5222-8222-222222222222.png",
        assetKind: "image",
        mimeType: "image/png",
        localPath: "q1-a.png",
        sizeBytes: imgBytes.byteLength,
        durationMs: null,
        itemStableKey: "l01-q01",
        slotKey: "a",
        sourceId: "L01",
      }),
    ];

    const putCalls: string[] = [];
    const registered: string[] = [];
    const adapter: MediaUploadAdapter = {
      async readBytes(localPath) {
        return localPath === "a.mp3" ? audioBytes : imgBytes;
      },
      async headObject(key) {
        if (key.endsWith(".mp3")) {
          return { sizeBytes: audioBytes.byteLength, sha256: audioSha };
        }
        return null;
      },
      async putObject(key) {
        putCalls.push(key);
      },
      async upsertReadyAsset(input) {
        registered.push(input.objectKey);
      },
    };

    const result = await uploadListeningMedia(adapter, entries, {
      actorId: "11111111-1111-4111-8111-111111111111",
    });

    expect(result).toEqual({
      total: 2,
      uploaded: 1,
      skippedExisting: 1,
      registered: 2,
      dryRun: false,
    });
    expect(putCalls).toHaveLength(1);
    expect(putCalls[0]).toMatch(/\.png$/);
    expect(registered).toHaveLength(2);
  });
});

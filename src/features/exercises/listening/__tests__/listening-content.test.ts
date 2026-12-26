import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { structuredExerciseImportSchema } from "@/features/exercises/contracts/schemas";
import { gradeStructuredSubmission } from "@/features/exercises/grading/grade-item";
import { MAX_IMAGE_UPLOAD_BYTES, MAX_UPLOAD_BYTES } from "@/lib/media/limits";

const LISTENING_DIR = join(process.cwd(), "content", "b1-preliminary", "listening");
const MANIFEST_PATH = join(process.cwd(), "data", "working", "listening", "media-manifest.json");

describe("B1 Preliminary Listening Papers L01-L04", () => {
  const files = readdirSync(LISTENING_DIR).filter((file) => file.endsWith(".json")).sort();

  it("contains all four 4-part listening papers with 100 verified questions, 16 audio keys, and 84 neutral Part 1 pictures", () => {
    expect(files).toEqual([
      "listening-test-01.json",
      "listening-test-02.json",
      "listening-test-03.json",
      "listening-test-04.json",
    ]);

    let totalQuestions = 0;
    const seenAudioKeys = new Set<string>();
    const seenImageKeys = new Set<string>();

    files.forEach((file, index) => {
      const raw = JSON.parse(readFileSync(join(LISTENING_DIR, file), "utf8")) as unknown;
      const parsed = structuredExerciseImportSchema.safeParse(raw);
      expect(parsed.success, `Schema check failed for ${file}`).toBe(true);
      if (!parsed.success) return;

      const data = parsed.data;
      expect(data.exerciseType).toBe("listening_test");
      expect(data.skillCode).toBe("LISTENING");
      expect(data.source.permissionStatus).toBe("permission-granted");
      expect(data.parts).toHaveLength(4);
      expect(data.items).toHaveLength(25);

      for (const part of data.parts) {
        expect(part.audioObjectKey).toBeTruthy();
        expect(part.audioObjectKey).toContain(`/audio/`);
        seenAudioKeys.add(part.audioObjectKey!);
      }

      const expectedSourceId = `L0${index + 1}`;
      for (const [qIdx, item] of data.items.entries()) {
        expect(item.sourceRef?.sourceId).toBe(expectedSourceId);
        expect(item.sourceRef?.questionNumber).toBe(qIdx + 1);
        expect(item.answerKey).toBeDefined();

        if (item.partKey === "part-1") {
          expect(item.content.kind).toBe("single_choice");
          if (item.content.kind === "single_choice") {
            expect(item.content.options).toHaveLength(3);
            for (const opt of item.content.options) {
              expect(opt.imageObjectKey).toContain("/images/");
              expect(opt.imageAlt?.trim().length).toBeGreaterThan(8);
              expect(opt.text).toBeUndefined();
              seenImageKeys.add(opt.imageObjectKey!);
            }
          }
        }
      }

      totalQuestions += data.items.length;
    });

    expect(totalQuestions).toBe(100);
    expect(seenAudioKeys.size).toBe(16);
    expect(seenImageKeys.size).toBe(84);
  });

  it("grades Part 1/2/4 choices and Part 3 gap-fill spelling, number, and date variants", () => {
    const [l01, l02, l03, l04] = files.map((file) =>
      structuredExerciseImportSchema.parse(
        JSON.parse(readFileSync(join(LISTENING_DIR, file), "utf8")),
      ),
    );

    const sampleItems = [
      l01!.items[0]!, // Q1 opt a
      l02!.items[3]!, // Q4 opt c (glasses + long hair, no moustache)
      l02!.items[4]!, // Q5 opt c (sunny + strong wind)
      l04!.items[4]!, // Q5 opt a (shirt & tie + shoulder-length hair)
      l01!.items[17]!, // Q18 "six" or "6"
      l01!.items[18]!, // Q19 "lombardio"
      l02!.items[17]!, // Q18 "15th February" / "15 February"
      l03!.items[17]!, // Q18 "The Passenger" / "Passenger"
      l04!.items[16]!, // Q17 "chemistry sets"
      l04!.items[17]!, // Q18 "eighty" / "80"
      l04!.items[18]!, // Q19 "Lockhart"
    ];

    const graded = gradeStructuredSubmission({
      items: sampleItems.map((item) => ({
        id: item.stableKey,
        itemKind: "question" as const,
        answerKey: item.answerKey!,
      })),
      responses: [
        { exerciseItemId: sampleItems[0]!.stableKey, optionId: "a" },
        { exerciseItemId: sampleItems[1]!.stableKey, optionId: "c" },
        { exerciseItemId: sampleItems[2]!.stableKey, optionId: "c" },
        { exerciseItemId: sampleItems[3]!.stableKey, optionId: "a" },
        { exerciseItemId: sampleItems[4]!.stableKey, text: " six " },
        { exerciseItemId: sampleItems[5]!.stableKey, text: "Lombardio" },
        { exerciseItemId: sampleItems[6]!.stableKey, text: "15th February" },
        { exerciseItemId: sampleItems[7]!.stableKey, text: "Passenger" },
        { exerciseItemId: sampleItems[8]!.stableKey, text: "CHEMISTRY SETS" },
        { exerciseItemId: sampleItems[9]!.stableKey, text: "eighty" },
        { exerciseItemId: sampleItems[10]!.stableKey, text: "lockhart" },
      ],
    });

    expect(graded.score).toBe(sampleItems.length);
    expect(graded.maxScore).toBe(sampleItems.length);
  });

  it("keeps prepared listening audio derivatives and images within upload limits when local manifest is present", () => {
    if (!existsSync(MANIFEST_PATH)) return;
    const manifest = JSON.parse(readFileSync(MANIFEST_PATH, "utf8")) as {
      assets: Array<{ assetKind: string; sizeBytes: number; localPath: string }>;
    };
    expect(manifest.assets).toHaveLength(100);
    for (const entry of manifest.assets) {
      const full = join(process.cwd(), entry.localPath);
      expect(existsSync(full), `Missing local media file ${entry.localPath}`).toBe(true);
      const actualSize = statSync(full).size;
      expect(actualSize).toBe(entry.sizeBytes);
      expect(actualSize).toBeLessThanOrEqual(
        entry.assetKind === "audio" ? MAX_UPLOAD_BYTES : MAX_IMAGE_UPLOAD_BYTES,
      );
    }

    // All four papers exceed the legacy 30-minute default duration.
    const sumsBySlug = new Map<string, number>();
    for (const entry of manifest.assets) {
      if (entry.assetKind !== "audio") continue;
      const slug = (entry as { exerciseSlug?: string }).exerciseSlug ?? "";
      const dur = (entry as { durationMs?: number | null }).durationMs ?? 0;
      sumsBySlug.set(slug, (sumsBySlug.get(slug) ?? 0) + dur);
    }
    expect(sumsBySlug.size).toBe(4);
    for (const [, totalMs] of sumsBySlug) {
      expect(totalMs).toBeGreaterThan(30 * 60_000);
    }
  });
});

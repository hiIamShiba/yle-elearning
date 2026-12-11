import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { structuredExerciseImportSchema } from "@/features/exercises/contracts/schemas";
import type { StructuredExerciseImport, StructuredExercisePayload } from "@/features/exercises/contracts/types";
import { gradeStructuredSubmission } from "@/features/exercises/grading/grade-item";
import { buildReadingPaperModel } from "@/features/exercises/reading/presentation";

const READING_DIR = join(process.cwd(), "content", "b1-preliminary", "reading");
const EXAMPLE_READING_PATH = join(
  process.cwd(),
  "src",
  "features",
  "exercises",
  "contracts",
  "fixtures",
  "reading-test.example.json",
);

function importToPayload(data: StructuredExerciseImport): StructuredExercisePayload {
  const partIds = new Map(data.parts.map((part, idx) => [part.partKey, `part-${idx + 1}`]));
  return {
    exerciseId: "test-exercise-id",
    slug: data.slug,
    title: data.title,
    exerciseType: data.exerciseType,
    instructions: data.instructions ?? null,
    difficulty: data.difficulty ?? null,
    settings: data.settings,
    parts: data.parts.map((part) => ({
      id: partIds.get(part.partKey)!,
      partKey: part.partKey,
      position: part.position,
      title: part.title,
      instructions: part.instructions ?? null,
      stimulus: part.stimulus,
      metadata: part.metadata,
      audio: null,
      stimulusImage: null,
    })),
    items: data.items.map((item, idx) => ({
      id: `item-${idx + 1}`,
      partId: partIds.get(item.partKey)!,
      stableKey: item.stableKey,
      position: item.position,
      itemKind: item.itemKind,
      prompt: item.prompt ?? null,
      content: item.content,
      sourceRef: item.sourceRef ?? null,
      optionImages: {},
    })),
  };
}

describe("B1 Preliminary Reading Papers R01-R04", () => {
  const files = readdirSync(READING_DIR).filter((file) => file.endsWith(".json")).sort();

  it("contains all four 6-part reading papers with 128 verified questions and valid reading models", () => {
    expect(files).toEqual([
      "reading-test-01.json",
      "reading-test-02.json",
      "reading-test-03.json",
      "reading-test-04.json",
    ]);

    let totalQuestions = 0;
    files.forEach((file, index) => {
      const raw = JSON.parse(readFileSync(join(READING_DIR, file), "utf8")) as unknown;
      const parsed = structuredExerciseImportSchema.safeParse(raw);
      expect(parsed.success, `Schema check failed for ${file}`).toBe(true);
      if (!parsed.success) return;

      const data = parsed.data;
      expect(data.exerciseType).toBe("reading_test");
      expect(data.skillCode).toBe("READING");
      expect(data.source.permissionStatus).toBe("permission-granted");
      expect(data.parts).toHaveLength(6);
      expect(data.items).toHaveLength(32);

      const perPartCounts = data.parts.map(
        (part) => data.items.filter((item) => item.partKey === part.partKey).length,
      );
      expect(perPartCounts).toEqual([5, 5, 5, 5, 6, 6]);

      const expectedSourceId = `R0${index + 1}`;
      for (const [qIdx, item] of data.items.entries()) {
        expect(item.sourceRef?.sourceId).toBe(expectedSourceId);
        expect(item.sourceRef?.questionNumber).toBe(qIdx + 1);
        expect(item.answerKey).toBeDefined();
      }

      // Part 2 & Part 4 distinct answer keys within their 8-option banks
      for (const partKey of ["part-2-matching", "part-4-gapped-text"]) {
        const partKeys = data.items
          .filter((item) => item.partKey === partKey)
          .map((item) =>
            item.answerKey && "correctOptionId" in item.answerKey.answer
              ? item.answerKey.answer.correctOptionId
              : null,
          );
        expect(new Set(partKeys).size).toBe(5);
      }

      const model = buildReadingPaperModel(importToPayload(data));
      expect(model, `buildReadingPaperModel failed for ${file}`).not.toBeNull();
      expect(model?.totalQuestions).toBe(32);
      expect(model?.parts[0].items.every((item) => item.options.length === 3)).toBe(true);
      expect(model?.parts[1].bank).toHaveLength(8);
      expect(model?.parts[2].items.every((item) => item.options.length === 4)).toBe(true);
      expect(model?.parts[3].bank).toHaveLength(8);
      expect(model?.parts[4].items.every((item) => item.options.length === 4)).toBe(true);
      expect(model?.parts[5].items.every((item) => item.maxWords === 1)).toBe(true);

      totalQuestions += data.items.length;
    });

    expect(totalQuestions).toBe(128);
  });

  it("returns null from buildReadingPaperModel for the 3-part example reading fixture", () => {
    const raw = JSON.parse(readFileSync(EXAMPLE_READING_PATH, "utf8")) as unknown;
    const parsed = structuredExerciseImportSchema.parse(raw);
    expect(buildReadingPaperModel(importToPayload(parsed))).toBeNull();
  });

  it("grades representative single-choice, matching, and open-cloze items including valid open-cloze variants", () => {
    const r01 = structuredExerciseImportSchema.parse(
      JSON.parse(readFileSync(join(READING_DIR, "reading-test-01.json"), "utf8")),
    );
    const r03 = structuredExerciseImportSchema.parse(
      JSON.parse(readFileSync(join(READING_DIR, "reading-test-03.json"), "utf8")),
    );
    const r04 = structuredExerciseImportSchema.parse(
      JSON.parse(readFileSync(join(READING_DIR, "reading-test-04.json"), "utf8")),
    );

    const sampleItems = [
      r01.items[0]!, // Q1 opt-a
      r01.items[5]!, // Q6 matching opt-b
      r01.items[15]!, // Q16 gapped text opt-d
      r01.items[26]!, // Q27 "not"
      r03.items[31]!, // Q32 "one" or "some"
      r04.items[26]!, // Q27 "never" or "not"
    ];

    const graded = gradeStructuredSubmission({
      items: sampleItems.map((item) => ({
        id: item.stableKey,
        itemKind: "question" as const,
        answerKey: item.answerKey!,
      })),
      responses: [
        { exerciseItemId: sampleItems[0].stableKey, optionId: "opt-a" },
        { exerciseItemId: sampleItems[1].stableKey, optionId: "opt-b" },
        { exerciseItemId: sampleItems[2].stableKey, optionId: "opt-d" },
        { exerciseItemId: sampleItems[3].stableKey, text: " Not " },
        { exerciseItemId: sampleItems[4].stableKey, text: "some" },
        { exerciseItemId: sampleItems[5].stableKey, text: "never" },
      ],
    });

    expect(graded.score).toBe(6);
    expect(graded.maxScore).toBe(6);
  });
});

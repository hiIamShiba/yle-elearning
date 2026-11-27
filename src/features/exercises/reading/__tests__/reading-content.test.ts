import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { structuredExerciseImportSchema } from "@/features/exercises/contracts/schemas";
import { gradeStructuredSubmission } from "@/features/exercises/grading/grade-item";

const READING_DIR = join(process.cwd(), "content", "b1-preliminary", "reading");

describe("B1 Preliminary Reading Papers R01-R04", () => {
  const files = readdirSync(READING_DIR).filter((file) => file.endsWith(".json")).sort();

  it("contains all four 6-part reading papers with 128 verified questions", () => {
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

      const expectedSourceId = `R0${index + 1}`;
      for (const [qIdx, item] of data.items.entries()) {
        expect(item.sourceRef?.sourceId).toBe(expectedSourceId);
        expect(item.sourceRef?.questionNumber).toBe(qIdx + 1);
        expect(item.answerKey).toBeDefined();
      }
      totalQuestions += data.items.length;
    });

    expect(totalQuestions).toBe(128);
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

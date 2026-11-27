import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { structuredExerciseImportSchema } from "@/features/exercises/contracts/schemas";
import { gradeStructuredSubmission } from "@/features/exercises/grading/grade-item";

const GRAMMAR_DIR = join(process.cwd(), "content", "b1-preliminary", "grammar");

function loadGrammarJson(fileName: string) {
  const raw = JSON.parse(readFileSync(join(GRAMMAR_DIR, fileName), "utf8")) as unknown;
  const parsed = structuredExerciseImportSchema.safeParse(raw);
  expect(parsed.success, `Schema check failed for ${fileName}`).toBe(true);
  if (!parsed.success) throw new Error(`Invalid schema: ${fileName}`);
  return parsed.data;
}

describe("Relative Clauses Learn + Exercise bank content", () => {
  const learn = loadGrammarJson("relative-clauses-learn.json");
  const bank = loadGrammarJson("relative-clauses-bank.json");

  it("validates Learn session structure and checkpoint grading", () => {
    expect(learn.exerciseType).toBe("grammar_lesson");
    expect(learn.skillCode).toBe("GRAMMAR");
    expect(learn.source.permissionStatus).toBe("permission-granted");
    expect(learn.parts).toHaveLength(5);

    const theoryBlocks = learn.items.filter((item) => item.itemKind === "theory_block");
    const checkpointItems = learn.items.filter((item) => item.partKey === "part-5-checkpoint");
    expect(theoryBlocks).toHaveLength(7);
    expect(checkpointItems).toHaveLength(5);

    const graded = gradeStructuredSubmission({
      items: checkpointItems.map((item) => ({
        id: item.stableKey,
        itemKind: "question" as const,
        answerKey: item.answerKey!,
      })),
      responses: [
        { exerciseItemId: "cp-q1", optionId: "opt-b" },
        { exerciseItemId: "cp-q2", optionId: "opt-b" },
        { exerciseItemId: "cp-q3", optionId: "opt-a" },
        { exerciseItemId: "cp-q4", optionId: "opt-c" },
        { exerciseItemId: "cp-q5", text: "Where" },
      ],
    });

    expect(graded.score).toBe(5);
    expect(graded.maxScore).toBe(5);
  });

  it("contains all 64 worksheet items (G02-G05) and 140 G01 items covering pages 1-10", () => {
    expect(bank.exerciseType).toBe("grammar_bank");
    expect(bank.skillCode).toBe("GRAMMAR");
    expect(bank.source.permissionStatus).toBe("permission-granted");
    expect(bank.parts).toHaveLength(10);
    expect(bank.items).toHaveLength(204);

    const worksheetKeys = ["worksheet-1", "worksheet-2", "worksheet-3", "worksheet-4"] as const;
    for (const key of worksheetKeys) {
      const wsItems = bank.items.filter((item) => item.partKey === key);
      expect(wsItems, `${key} count`).toHaveLength(16);
      for (const item of wsItems) {
        expect(item.content.kind).toBe("short_text");
        if (item.content.kind === "short_text") {
          expect(item.content.sourceSentence).toMatch(/\*[^*]+\*/);
        }
      }
    }

    const g01SectionCounts = [
      ["g01-section-1", 35],
      ["g01-section-2", 25],
      ["g01-section-3", 15],
      ["g01-section-4", 35],
      ["g01-section-5", 10],
      ["g01-section-6", 20],
    ] as const;
    for (const [partKey, expectedCount] of g01SectionCounts) {
      expect(bank.items.filter((item) => item.partKey === partKey)).toHaveLength(expectedCount);
    }

    const g01Pages = new Set<number>();
    for (const item of [...learn.items, ...bank.items]) {
      if (item.sourceRef?.sourceId === "G01" && item.sourceRef.page) {
        g01Pages.add(item.sourceRef.page);
      }
    }
    for (let page = 1; page <= 10; page += 1) {
      expect(g01Pages.has(page), `Expected G01 page ${page} to be covered`).toBe(true);
    }
  });

  it("accepts valid relative pronoun variants and omissions without losing case/punctuation tolerance", () => {
    const ws1q1 = bank.items.find((item) => item.stableKey === "worksheet-1-q01")!;
    const ws2q1 = bank.items.find((item) => item.stableKey === "worksheet-2-q01")!;

    for (const variant of [
      "She worked for a man who used to be an athlete.",
      "she worked for a man that used to be an athlete",
    ]) {
      const res = gradeStructuredSubmission({
        items: [{ id: ws1q1.stableKey, itemKind: "question", answerKey: ws1q1.answerKey! }],
        responses: [{ exerciseItemId: ws1q1.stableKey, text: variant }],
      });
      expect(res.score, variant).toBe(1);
    }

    for (const variant of [
      "We ate the fruit I bought.",
      "We ate the fruit that I bought",
      "We ate the fruit which I bought.",
    ]) {
      const res = gradeStructuredSubmission({
        items: [{ id: ws2q1.stableKey, itemKind: "question", answerKey: ws2q1.answerKey! }],
        responses: [{ exerciseItemId: ws2q1.stableKey, text: variant }],
      });
      expect(res.score, variant).toBe(1);
    }
  });

  it("hides self-check model answers when blank and excludes self-check from auto accuracy", () => {
    const s3q1 = bank.items.find((item) => item.stableKey === "g01-s3-q01")!;
    expect(s3q1.itemKind).toBe("self_check");

    const blankRes = gradeStructuredSubmission({
      items: [{ id: s3q1.stableKey, itemKind: "self_check", answerKey: s3q1.answerKey! }],
      responses: [{ exerciseItemId: s3q1.stableKey, text: "   " }],
    });
    expect(blankRes.score).toBe(0);
    expect(blankRes.maxScore).toBe(0);
    expect(blankRes.items[0]?.feedback.mode).toBe("self_check");
    if (blankRes.items[0]?.feedback.mode === "self_check") {
      expect(blankRes.items[0].feedback.modelAnswers).toEqual([]);
    }

    const committedRes = gradeStructuredSubmission({
      items: [{ id: s3q1.stableKey, itemKind: "self_check", answerKey: s3q1.answerKey! }],
      responses: [{ exerciseItemId: s3q1.stableKey, text: "I gave you a book which had many pictures." }],
    });
    expect(committedRes.score).toBe(0);
    expect(committedRes.maxScore).toBe(0);
    expect(committedRes.items[0]?.score).toBeNull();
    expect(committedRes.items[0]?.isCorrect).toBeNull();
    if (committedRes.items[0]?.feedback.mode === "self_check") {
      expect(committedRes.items[0].feedback.modelAnswers.length).toBeGreaterThan(0);
    }
  });
});

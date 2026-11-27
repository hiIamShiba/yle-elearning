import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { structuredExerciseImportSchema } from "@/features/exercises/contracts/schemas";

const FIXTURES_DIR = join(
  process.cwd(),
  "src",
  "features",
  "exercises",
  "contracts",
  "fixtures",
);

function loadFixture(name: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(FIXTURES_DIR, name), "utf8")) as Record<string, unknown>;
}

describe("structured exercise import schemas", () => {
  it.each([
    "vocab-deck.example.json",
    "grammar-lesson.example.json",
    "grammar-bank.example.json",
    "reading-test.example.json",
    "listening-test.example.json",
  ])("accepts the original %s fixture", (file) => {
    const parsed = structuredExerciseImportSchema.safeParse(loadFixture(file));
    expect(parsed.success).toBe(true);
  });

  it("rejects mismatched skill codes for an exercise type", () => {
    const reading = loadFixture("reading-test.example.json");
    reading.skillCode = "LISTENING";
    expect(structuredExerciseImportSchema.safeParse(reading).success).toBe(false);
  });

  it("rejects study items with answer keys and questions without answer keys", () => {
    const vocab = loadFixture("vocab-deck.example.json");
    const items = vocab.items as Array<Record<string, unknown>>;
    items[0] = {
      ...items[0],
      answerKey: { answer: { modelAnswers: ["x"] }, scoringConfig: { mode: "self_check" } },
    };
    expect(structuredExerciseImportSchema.safeParse(vocab).success).toBe(false);

    const reading = loadFixture("reading-test.example.json");
    const rItems = reading.items as Array<Record<string, unknown>>;
    delete rItems[0].answerKey;
    expect(structuredExerciseImportSchema.safeParse(reading).success).toBe(false);
  });

  it("rejects invalid option ids and unsafe storage keys", () => {
    const reading = loadFixture("reading-test.example.json");
    const rItems = reading.items as Array<Record<string, unknown>>;
    rItems[0] = {
      ...rItems[0],
      answerKey: { answer: { correctOptionId: "non-existent" }, scoringConfig: { mode: "exact_option" } },
    };
    expect(structuredExerciseImportSchema.safeParse(reading).success).toBe(false);

    const listening = loadFixture("listening-test.example.json");
    const parts = listening.parts as Array<Record<string, unknown>>;
    parts[0] = { ...parts[0], audioObjectKey: "../secret.mp3" };
    expect(structuredExerciseImportSchema.safeParse(listening).success).toBe(false);
  });

  it("rejects non-consecutive part or item positions and duplicate stable keys", () => {
    const grammar = loadFixture("grammar-bank.example.json");
    const items = grammar.items as Array<Record<string, unknown>>;
    items[1] = { ...items[1], position: 3 };
    expect(structuredExerciseImportSchema.safeParse(grammar).success).toBe(false);

    items[1] = { ...items[1], position: 2, stableKey: items[0].stableKey };
    expect(structuredExerciseImportSchema.safeParse(grammar).success).toBe(false);
  });
});

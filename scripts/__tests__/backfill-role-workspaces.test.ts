import { describe, expect, it } from "vitest";
import { isQualifyingLegacyAttempt } from "../backfill-role-workspaces";

describe("isQualifyingLegacyAttempt", () => {
  it("returns false for unsubmitted partial attempts", () => {
    expect(
      isQualifyingLegacyAttempt({
        submittedAt: null,
        exerciseType: "reading_test",
        requiredItemIds: ["item-1"],
        answers: [{ exercise_item_id: "item-1", response: { optionId: "A" }, feedback: null }],
      }),
    ).toBe(false);
  });

  it("requires non-whitespace dictation responses for all required items", () => {
    expect(
      isQualifyingLegacyAttempt({
        submittedAt: "2026-11-08T21:32:56Z",
        exerciseType: "dictation",
        requiredItemIds: ["item-1", "item-2"],
        answers: [
          { exercise_item_id: "item-1", response: { text: "Hello" }, feedback: [] },
          { exercise_item_id: "item-2", response: { text: "   " }, feedback: [] },
        ],
      }),
    ).toBe(false);

    expect(
      isQualifyingLegacyAttempt({
        submittedAt: "2026-11-08T21:32:56Z",
        exerciseType: "dictation",
        requiredItemIds: ["item-1", "item-2"],
        answers: [
          { exercise_item_id: "item-1", response: { text: "Hello" }, feedback: [] },
          { exercise_item_id: "item-2", response: { text: "World" }, feedback: [] },
        ],
      }),
    ).toBe(true);
  });

  it("rejects partial single-section grammar bank submissions", () => {
    expect(
      isQualifyingLegacyAttempt({
        submittedAt: "2026-11-28T06:17:43Z",
        exerciseType: "grammar_bank",
        requiredItemIds: ["item-1", "item-2"],
        answers: [{ exercise_item_id: "item-1", response: { text: "who" }, feedback: {} }],
      }),
    ).toBe(false);

    expect(
      isQualifyingLegacyAttempt({
        submittedAt: "2026-11-28T06:17:43Z",
        exerciseType: "grammar_lesson",
        requiredItemIds: ["item-1", "item-2"],
        answers: [
          { exercise_item_id: "item-1", response: { optionId: "B" }, feedback: {} },
          { exercise_item_id: "item-2", response: { text: "where" }, feedback: {} },
        ],
      }),
    ).toBe(true);
  });
});

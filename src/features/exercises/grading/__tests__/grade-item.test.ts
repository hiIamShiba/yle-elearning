import { describe, expect, it } from "vitest";
import {
  gradeStructuredSubmission,
  normalizeTextAnswer,
} from "@/features/exercises/grading/grade-item";

describe("normalizeTextAnswer", () => {
  it("normalizes unicode, whitespace, case, and punctuation according to config", () => {
    expect(
      normalizeTextAnswer("  caf\u00e9,   AND   tea! ", {
        mode: "normalized_text",
        ignoreCase: true,
        ignorePunctuation: true,
        trimWhitespace: true,
      }),
    ).toBe("café and tea");

    expect(
      normalizeTextAnswer("Cafe!", {
        mode: "normalized_text",
        ignoreCase: false,
        ignorePunctuation: false,
        trimWhitespace: true,
      }),
    ).toBe("Cafe!");
  });
});

describe("gradeStructuredSubmission", () => {
  it("grades exact_option and normalized_text items and excludes self_check from accuracy", () => {
    const result = gradeStructuredSubmission({
      items: [
        {
          id: "11111111-1111-4111-8111-111111111111",
          itemKind: "question",
          answerKey: {
            answer: { correctOptionId: "opt-b", explanation: "Notice states silent phones." },
            scoringConfig: { mode: "exact_option" },
          },
        },
        {
          id: "22222222-2222-4222-8222-222222222222",
          itemKind: "question",
          answerKey: {
            answer: { acceptedAnswers: ["which", "that"] },
            scoringConfig: {
              mode: "normalized_text",
              ignoreCase: true,
              ignorePunctuation: true,
              trimWhitespace: true,
            },
          },
        },
        {
          id: "33333333-3333-4333-8333-333333333333",
          itemKind: "self_check",
          answerKey: {
            answer: { modelAnswers: ["My sister, who lives in Da Nang, works as an architect."] },
            scoringConfig: { mode: "self_check" },
          },
        },
      ],
      responses: [
        { exerciseItemId: "11111111-1111-4111-8111-111111111111", optionId: "opt-b" },
        { exerciseItemId: "22222222-2222-4222-8222-222222222222", text: "  THAT! " },
        { exerciseItemId: "33333333-3333-4333-8333-333333333333", text: "My sister, who lives here, works." },
      ],
    });

    expect(result.score).toBe(2);
    expect(result.maxScore).toBe(2);
    expect(result.items[0].isCorrect).toBe(true);
    expect(result.items[1].isCorrect).toBe(true);
    expect(result.items[2].score).toBeNull();
    expect(result.items[2].isCorrect).toBeNull();
    expect(result.items[2].feedback).toMatchObject({
      mode: "self_check",
      modelAnswers: ["My sister, who lives in Da Nang, works as an architect."],
    });
  });

  it("hides self_check model answers when the response is blank", () => {
    const result = gradeStructuredSubmission({
      items: [
        {
          id: "33333333-3333-4333-8333-333333333333",
          itemKind: "self_check",
          answerKey: {
            answer: { modelAnswers: ["Model sentence."] },
            scoringConfig: { mode: "self_check" },
          },
        },
      ],
      responses: [{ exerciseItemId: "33333333-3333-4333-8333-333333333333", text: "   " }],
    });

    expect(result.score).toBe(0);
    expect(result.maxScore).toBe(0);
    expect(result.items[0].feedback).toEqual({
      mode: "self_check",
      responseText: "",
      modelAnswers: [],
      rubric: null,
    });
  });
});

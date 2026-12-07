import { describe, expect, it } from "vitest";

import { gradePracticeSentence } from "@/features/exercises/dictation/practice/feedback";
import type { DictationScoringConfig } from "@/features/exercises/dictation/types";

const config: DictationScoringConfig = {
  mode: "word_accuracy", ignoreCase: true, ignorePunctuation: true,
};

function grade(expected: string, response: string, unheard = false) {
  const feedback = gradePracticeSentence({ expected, response, unheard, config });
  if (!feedback) throw new Error("Expected sentence to be gradeable.");
  return feedback;
}

describe("practice check feedback", () => {
  it("marks the learner's last word while keeping the expected word private", () => {
    const feedback = grade("Jasper collects purple shells.", "Jasper collects purple shell");
    expect(feedback.exact).toBe(false);
    expect(feedback.words.at(-1)).toEqual({ text: "shell", start: 23, end: 28, kind: "substituted" });
    expect(feedback.cue).toBe("Listen again to the ending.");
    expect(JSON.stringify(feedback)).not.toContain("shells");
  });

  it("locates a missing word without returning it", () => {
    const feedback = grade("Jasper collects purple shells.", "Jasper collects shells");
    expect(feedback.gaps).toEqual([{ before: 2 }]);
    expect(feedback.words.every((word) => word.kind === "correct")).toBe(true);
    expect(feedback.exact).toBe(false);
    expect(feedback.cue).toBe("Listen again to the middle of the sentence.");
    expect(JSON.stringify(feedback)).not.toContain("purple");

    const missingEnd = grade("Jasper collects purple shells.", "Jasper collects purple");
    expect(missingEnd.gaps).toEqual([{ before: 3 }]);
    expect(missingEnd.cue).toBe("Listen again to the ending.");
  });

  it("treats an extra word as imperfect even with all expected words present", () => {
    const feedback = grade("Jasper collects purple shells.", "Jasper collects big purple shells");
    expect(feedback.exact).toBe(false);
    expect(feedback.words.filter((word) => word.kind === "extra").map((word) => word.text)).toEqual(["big"]);
  });

  it("keeps original offsets through Unicode, whitespace and punctuation normalization", () => {
    const input = "  🙂   —  CAFE\u0301!";
    const feedback = grade("🙂 café", input);
    expect(feedback.exact).toBe(true);
    expect(feedback.words.map(({ start, end }) => input.slice(start, end))).toEqual(["🙂", "CAFE\u0301!"]);
    expect(feedback.cue).toBeNull();
  });

  it("offers a cue for completely incorrect and explicitly unheard responses", () => {
    const noMatch = grade("Jasper collects purple shells.", "banana coffee");
    expect(noMatch.exact).toBe(false);
    expect(noMatch.words.map((word) => word.kind)).toEqual(["substituted", "substituted"]);
    expect(noMatch.gaps).toEqual([{ before: 2 }]);
    expect(noMatch.cue).toBeTruthy();
    expect(JSON.stringify(noMatch)).not.toMatch(/Jasper|collects|purple|shells/);

    expect(grade("Jasper collects purple shells.", "", true)).toMatchObject({ exact: false, words: [], gaps: [], cue: expect.any(String) });
  });
});

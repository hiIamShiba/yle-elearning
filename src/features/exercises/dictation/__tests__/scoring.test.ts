import { describe, expect, it } from "vitest";
import { gradeDictation } from "@/features/exercises/dictation/scoring";
import type { DictationScoringConfig } from "@/features/exercises/dictation/types";

const config: DictationScoringConfig = { mode: "word_accuracy", ignoreCase: true, ignorePunctuation: true };
const grade = (expected: string, response: string) => gradeDictation({ expected, response, config });

describe("gradeDictation", () => {
  it("scores normalized exact matches as correct", () => {
    expect(grade("Hello, WORLD!", "hello world")).toEqual({ score: 1, isCorrect: true, expected: ["hello", "world"], response: ["hello", "world"], diff: [
      { type: "correct", expected: "hello", response: "hello", expectedIndex: 0, responseIndex: 0 },
      { type: "correct", expected: "world", response: "world", expectedIndex: 1, responseIndex: 1 },
    ] });
  });
  it("marks a missing word", () => {
    expect(grade("a b c", "a c")).toMatchObject({ score: 2 / 3, isCorrect: false, diff: [
      { type: "correct", expectedIndex: 0, responseIndex: 0 },
      { type: "missing", expected: "b", expectedIndex: 1 },
      { type: "correct", expectedIndex: 2, responseIndex: 1 },
    ] });
  });
  it("reports extra words without reducing score or correctness", () => {
    expect(grade("a c", "a b c")).toMatchObject({ score: 1, isCorrect: true, diff: [
      { type: "correct", expectedIndex: 0, responseIndex: 0 },
      { type: "extra", response: "b", responseIndex: 1 },
      { type: "correct", expectedIndex: 1, responseIndex: 2 },
    ] });
  });
  it("pairs unmatched words as substitutions", () => {
    expect(grade("a b c", "a x c")).toMatchObject({ score: 2 / 3, diff: [
      { type: "correct", expectedIndex: 0, responseIndex: 0 },
      { type: "substituted", expected: "b", response: "x", expectedIndex: 1, responseIndex: 1 },
      { type: "correct", expectedIndex: 2, responseIndex: 2 },
    ] });
  });
  it("marks all expected words missing for an empty response", () => {
    expect(grade("a b", "")).toEqual({ score: 0, isCorrect: false, expected: ["a", "b"], response: [], diff: [
      { type: "missing", expected: "a", expectedIndex: 0 }, { type: "missing", expected: "b", expectedIndex: 1 },
    ] });
  });
  it("scores two empty inputs as correct", () => {
    expect(grade("", "")).toEqual({ score: 1, isCorrect: true, expected: [], response: [], diff: [] });
  });
  it("scores empty expected and nonempty response as zero", () => {
    expect(grade("", "a")).toEqual({ score: 0, isCorrect: false, expected: [], response: ["a"], diff: [{ type: "extra", response: "a", responseIndex: 0 }] });
  });
  it("uses LCS instead of positional comparison with full precision", () => {
    expect(grade("a b c", "b c")).toMatchObject({ score: 2 / 3, diff: [
      { type: "missing", expected: "a", expectedIndex: 0 },
      { type: "correct", expected: "b", expectedIndex: 1, responseIndex: 0 },
      { type: "correct", expected: "c", expectedIndex: 2, responseIndex: 1 },
    ] });
  });
  it("resolves LCS ties by consuming expected first, deterministically", () => {
    const result = grade("a b", "b a");
    expect(result.diff).toEqual([
      { type: "missing", expected: "a", expectedIndex: 0 },
      { type: "correct", expected: "b", response: "b", expectedIndex: 1, responseIndex: 0 },
      { type: "extra", response: "a", responseIndex: 1 },
    ]);
    expect(grade("a b", "b a")).toEqual(result);
  });
  it("aligns repeated words without double-counting", () => {
    const result = grade("the cat sat on the mat", "the cat sat on a mat");
    expect(result.score).toBe(5 / 6);
    expect(result.isCorrect).toBe(false);
    expect(result.diff.filter((entry) => entry.type === "correct")).toHaveLength(5);
    expect(result.diff[4]).toEqual({ type: "substituted", expected: "the", response: "a", expectedIndex: 4, responseIndex: 4 });
  });
  it("pairs residual words within each gap, not across matched words", () => {
    expect(grade("a b c d", "x b c y").diff).toEqual([
      { type: "substituted", expected: "a", response: "x", expectedIndex: 0, responseIndex: 0 },
      { type: "correct", expected: "b", response: "b", expectedIndex: 1, responseIndex: 1 },
      { type: "correct", expected: "c", response: "c", expectedIndex: 2, responseIndex: 2 },
      { type: "substituted", expected: "d", response: "y", expectedIndex: 3, responseIndex: 3 },
    ]);
    expect(grade("a b", "b x").diff).toEqual([
      { type: "missing", expected: "a", expectedIndex: 0 },
      { type: "correct", expected: "b", response: "b", expectedIndex: 1, responseIndex: 0 },
      { type: "extra", response: "x", responseIndex: 1 },
    ]);
  });
  it("handles uneven unmatched gaps in order", () => {
    expect(grade("a b c", "x c").diff).toEqual([
      { type: "substituted", expected: "a", response: "x", expectedIndex: 0, responseIndex: 0 },
      { type: "missing", expected: "b", expectedIndex: 1 },
      { type: "correct", expected: "c", response: "c", expectedIndex: 2, responseIndex: 1 },
    ]);
  });
  it("grades the normalized form identically", () => {
    const result = grade("  Café, CAT! ", "cafe\u0301 dog");
    expect(grade(result.expected.join(" "), result.response.join(" "))).toEqual(result);
  });
  it("honors case and punctuation configuration", () => {
    expect(gradeDictation({ expected: "Cat!", response: "cat", config: { ...config, ignoreCase: false, ignorePunctuation: false } })).toMatchObject({ score: 0, isCorrect: false, diff: [{ type: "substituted", expected: "Cat!", response: "cat" }] });
  });
});

import { describe, expect, it } from "vitest";
import { normalizeForScoring } from "@/features/exercises/dictation/normalization";
import type { DictationScoringConfig } from "@/features/exercises/dictation/types";

const config: DictationScoringConfig = {
  mode: "word_accuracy",
  ignoreCase: false,
  ignorePunctuation: false,
};

describe("ignoreCase", () => {
  it("folds case when enabled", () => {
    expect(normalizeForScoring("The Cat", { ...config, ignoreCase: true })).toEqual(["the", "cat"]);
  });

  it("preserves case when disabled", () => {
    expect(normalizeForScoring("The Cat", config)).toEqual(["The", "Cat"]);
  });
});

describe("whitespace", () => {
  it("trims and collapses internal runs", () => {
    expect(normalizeForScoring("  a \t \n b  ", config)).toEqual(["a", "b"]);
  });

  it("returns an empty array for whitespace only", () => {
    expect(normalizeForScoring(" \t\n ", config)).toEqual([]);
  });

  it("returns an empty array for empty input", () => {
    expect(normalizeForScoring("", config)).toEqual([]);
  });
});

describe("ignorePunctuation", () => {
  const ignoring = { ...config, ignorePunctuation: true };

  it("strips an apostrophe inside a contraction", () => {
    expect(normalizeForScoring("don't", ignoring)).toEqual(["dont"]);
  });

  it("strips a possessive apostrophe", () => {
    expect(normalizeForScoring("John's", ignoring)).toEqual(["Johns"]);
  });

  it("strips curved and straight quotes", () => {
    expect(normalizeForScoring("“hi”", ignoring)).toEqual(["hi"]);
    expect(normalizeForScoring('"hi"', ignoring)).toEqual(["hi"]);
  });

  it("strips trailing punctuation", () => {
    expect(normalizeForScoring("cat.", ignoring)).toEqual(["cat"]);
  });

  it("keeps punctuation when disabled", () => {
    expect(normalizeForScoring("cat.", config)).toEqual(["cat."]);
  });

  it("collapses a hyphenated compound", () => {
    expect(normalizeForScoring("well-known", ignoring)).toEqual(["wellknown"]);
  });

  it("returns an empty array when only punctuation remains", () => {
    expect(normalizeForScoring("  …! —  ", ignoring)).toEqual([]);
  });

  it("preserves symbols including supplementary code points", () => {
    expect(normalizeForScoring("£5 + 😀!", ignoring)).toEqual(["£5", "+", "😀"]);
  });
});

describe("unicode", () => {
  it("normalizes NFC and NFD to the same words", () => {
    expect(normalizeForScoring("café", config)).toEqual(["café"]);
    expect(normalizeForScoring("cafe\u0301", config)).toEqual(["café"]);
  });
});

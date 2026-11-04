import { normalizeForScoring } from "@/features/exercises/dictation/normalization";
import type { DictationScoringConfig, DiffEntry } from "@/features/exercises/dictation/types";

export type DictationGradeResult = {
  score: number;
  isCorrect: boolean;
  expected: string[];
  response: string[];
  diff: DiffEntry[];
};

type Match = { expectedIndex: number; responseIndex: number };

function matchedWords(expected: string[], response: string[]): Match[] {
  const lengths = Array.from({ length: expected.length + 1 }, () =>
    Array<number>(response.length + 1).fill(0),
  );
  for (let i = expected.length - 1; i >= 0; i--) {
    for (let j = response.length - 1; j >= 0; j--) {
      lengths[i][j] = expected[i] === response[j]
        ? 1 + lengths[i + 1][j + 1]
        : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
    }
  }

  const matches: Match[] = [];
  let i = 0;
  let j = 0;
  while (i < expected.length && j < response.length) {
    if (expected[i] === response[j]) {
      matches.push({ expectedIndex: i++, responseIndex: j++ });
    } else if (lengths[i + 1][j] >= lengths[i][j + 1]) {
      i++;
    } else {
      j++;
    }
  }
  return matches;
}

export function gradeDictation(input: {
  expected: string;
  response: string;
  config: DictationScoringConfig;
}): DictationGradeResult {
  const expected = normalizeForScoring(input.expected, input.config);
  const response = normalizeForScoring(input.response, input.config);
  const matches = matchedWords(expected, response);
  const diff: DiffEntry[] = [];
  let i = 0;
  let j = 0;

  // The sentinel flushes the final gap; each earlier gap ends at a real match.
  for (const match of [...matches, { expectedIndex: expected.length, responseIndex: response.length }]) {
    while (i < match.expectedIndex && j < match.responseIndex) {
      diff.push({ type: "substituted", expected: expected[i], response: response[j], expectedIndex: i, responseIndex: j });
      i++;
      j++;
    }
    while (i < match.expectedIndex) {
      diff.push({ type: "missing", expected: expected[i], expectedIndex: i });
      i++;
    }
    while (j < match.responseIndex) {
      diff.push({ type: "extra", response: response[j], responseIndex: j });
      j++;
    }
    if (i < expected.length && j < response.length) {
      diff.push({ type: "correct", expected: expected[i], response: response[j], expectedIndex: i, responseIndex: j });
      i++;
      j++;
    }
  }

  const score = expected.length === 0 ? (response.length === 0 ? 1 : 0) : matches.length / expected.length;
  return { score, isCorrect: score === 1, expected, response, diff };
}

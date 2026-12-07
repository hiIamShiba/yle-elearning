import { normalizeForScoring } from "@/features/exercises/dictation/normalization";
import { gradeDictation } from "@/features/exercises/dictation/scoring";
import type { PracticeFeedback } from "@/features/exercises/dictation/practice/types";
import type { DictationScoringConfig } from "@/features/exercises/dictation/types";

const MAX_ALIGNMENT_CELLS = 1_000_000;

function listenCue(index: number, wordCount: number, isMissing: boolean): string {
  if (wordCount <= 1) return "Listen again to the whole sentence.";
  if (index === 0) return "Listen again to the beginning.";
  if (isMissing ? index >= wordCount : index >= wordCount - 1) return "Listen again to the ending.";
  return "Listen again to the middle of the sentence.";
}

/** The check receipt only contains learner-entered text, response positions, and generic cues. */
export function gradePracticeSentence(input: {
  expected: string;
  response: string;
  unheard: boolean;
  config: DictationScoringConfig;
}): PracticeFeedback | null {
  if (input.unheard) {
    return { exact: false, words: [], gaps: [], cue: "Replay the sentence and listen for any words you recognize." };
  }

  const words: PracticeFeedback["words"] = [];
  for (const match of input.response.matchAll(/\S+/gu)) {
    const text = match[0];
    if (normalizeForScoring(text, input.config).length) {
      words.push({ text, start: match.index, end: match.index + text.length, kind: "correct" });
    }
  }

  const wordCount = normalizeForScoring(input.expected, input.config).length;
  if (!wordCount || (wordCount + 1) * (words.length + 1) > MAX_ALIGNMENT_CELLS) return null;

  const { diff } = gradeDictation(input);
  const gaps = new Set<number>();
  let responseIndex = 0;
  let firstIssue: number | undefined;
  let firstIssueMissing = false;
  for (const entry of diff) {
    if (entry.type !== "correct" && firstIssue === undefined) {
      firstIssue = responseIndex;
      firstIssueMissing = entry.type === "missing";
    }
    if (entry.type === "missing") {
      gaps.add(responseIndex);
    } else {
      words[entry.responseIndex].kind = entry.type;
      responseIndex++;
    }
  }

  return {
    exact: firstIssue === undefined,
    words,
    gaps: [...gaps].map((before) => ({ before })),
    cue: firstIssue === undefined ? null : listenCue(firstIssue, words.length, firstIssueMissing),
  };
}

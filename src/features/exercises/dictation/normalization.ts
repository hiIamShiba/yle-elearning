import type { DictationScoringConfig } from "@/features/exercises/dictation/types";

export function normalizeForScoring(raw: string, config: DictationScoringConfig): string[] {
  let text = raw.normalize("NFC").trim().replace(/\s+/gu, " ");

  if (config.ignoreCase) text = text.toLowerCase();
  if (config.ignorePunctuation) text = text.replace(/\p{P}/gu, "");

  return text.trim() ? text.trim().split(/\s+/u) : [];
}

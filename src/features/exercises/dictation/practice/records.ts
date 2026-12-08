import "server-only";

import { z } from "zod";

import type { PracticeItemState, PracticeResult, StudyLine } from "@/features/exercises/dictation/practice/types";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";

export const MAX_PRACTICE_ITEMS = 200;
const MAX_STUDY_LINE_CHARACTERS = 5000;

const feedbackSchema = z.object({
  exact: z.boolean(),
  words: z.array(z.object({
    text: z.string(),
    start: z.number().int().nonnegative(),
    end: z.number().int().nonnegative(),
    kind: z.enum(["correct", "extra", "substituted"]),
  })),
  gaps: z.array(z.object({ before: z.number().int().nonnegative() })),
  cue: z.string().nullable(),
});

export const practiceResponseSchema = z.object({ text: z.string(), unheard: z.boolean() });

const itemSchema = z.object({
  exercise_item_id: z.uuid(),
  position: z.number().int().positive(),
  draft: z.string(),
  latest_response: practiceResponseSchema.nullable(),
  latest_feedback: feedbackSchema.nullable(),
  check_count: z.number().int().nonnegative(),
  revealed_at: z.string().nullable(),
  corrected_after_replay: z.boolean(),
  first_checked_at: z.string().nullable(),
});

const studyLineSchema = z.object({
  exercise_item_id: z.uuid(),
  study_text: z.string().min(1).max(MAX_STUDY_LINE_CHARACTERS * 2)
    .refine((text) => Array.from(text).length <= MAX_STUDY_LINE_CHARACTERS),
  speaker_label: z.string().nullable(),
});

const outcomes = {
  first_exact: "first-check-match",
  corrected: "later-correction",
  revealed: "revealed",
  unresolved: "unresolved",
} as const;

const summarySchema = z.object({
  total: z.number().int().positive(),
  firstExact: z.number().int().nonnegative(),
  corrected: z.number().int().nonnegative(),
  revealed: z.number().int().nonnegative(),
  unresolved: z.number().int().nonnegative(),
  transcriptOpenedBeforeFirstCheck: z.boolean().nullable(),
  items: z.array(z.object({
    itemId: z.uuid(),
    position: z.number().int().positive(),
    outcome: z.enum(["first_exact", "corrected", "revealed", "unresolved"]),
    correctedAfterReplay: z.boolean(),
  })),
});

export const resultSchema = z.object({
  id: z.uuid(),
  exercise_id: z.uuid(),
  session_id: z.uuid(),
  finished_at: z.string(),
  transcript_opened_at: z.string().nullable(),
  summary: summarySchema,
});

const stateSchema = z.object({
  session: z.object({
    id: z.uuid(),
    exercise_id: z.uuid(),
    content_revision: z.number().int().positive(),
    active_tab: z.enum(["transcript", "dictation"]),
    active_item_id: z.uuid(),
    revision: z.number().int().nonnegative(),
    transcript_opened_at: z.string().nullable(),
    finished_at: z.string().nullable(),
    review_result_id: z.uuid().nullable(),
  }),
  items: z.array(itemSchema).max(MAX_PRACTICE_ITEMS),
  lines: z.array(studyLineSchema).min(1).max(MAX_PRACTICE_ITEMS).optional(),
  line: studyLineSchema.optional(),
  feedback: feedbackSchema.optional(),
  result: resultSchema.optional(),
  reviewSummary: summarySchema.optional(),
});

export type PracticeState = z.infer<typeof stateSchema>;
type ResultRecord = z.infer<typeof resultSchema>;

export class PracticeRequestError extends Error {
  constructor(message: string, readonly code?: "conflict" | "unresolved") {
    super(message);
  }
}

export function readPracticeState(data: unknown, error: { message: string; code: string } | null): PracticeState {
  switch (error?.message) {
    case "stale_revision":
      throw new PracticeRequestError("Your saved practice changed. Reload to see the latest version.", "conflict");
    case "unresolved_lines":
      throw new PracticeRequestError("Confirm that you want to finish with unresolved sentences.", "unresolved");
    case "practice_unavailable":
      throw new PracticeRequestError("This practice session is unavailable.");
    case "finished_session":
      throw new PracticeRequestError("This practice session is already finished.");
    case "sentence_sealed":
      throw new PracticeRequestError("This sentence already has a match. You can continue to the next sentence.");
    case "reveal_unavailable":
      throw new PracticeRequestError("A reveal is available after a check that needs another try.");
  }
  if (error) throw new Error(`Dictation practice database request failed (${error.code}).`);
  return stateSchema.parse(data);
}

export async function mutatePractice(userId: string, sessionId: string, operation: string, input: Json = {}) {
  const { data, error } = await getSupabaseAdminClient().rpc("mutate_dictation_practice", {
    p_user_id: userId,
    p_session_id: sessionId,
    p_operation: operation,
    p_input: input,
  });
  return readPracticeState(data, error);
}

export function toPracticeItem(item: z.infer<typeof itemSchema>): PracticeItemState {
  return {
    itemId: item.exercise_item_id,
    draft: item.draft,
    checkCount: item.check_count,
    feedback: item.latest_feedback,
    revealedAt: item.revealed_at,
    latestResponse: item.latest_response?.text ?? null,
    correctedAfterReplay: item.corrected_after_replay,
    firstCheckedAt: item.first_checked_at,
  };
}

export function toStudyLine(line: z.infer<typeof studyLineSchema>): StudyLine {
  return { itemId: line.exercise_item_id, text: line.study_text, speaker: line.speaker_label };
}

export function toPracticeResult(record: ResultRecord, review?: {
  session: PracticeState["session"];
  summary: ResultRecord["summary"];
}): PracticeResult {
  const summary = review?.summary ?? record.summary;
  return {
    attemptId: record.id,
    exerciseId: record.exercise_id,
    sessionId: review?.session.id ?? record.session_id,
    reviewAttemptId: review ? record.id : null,
    firstCheckMatches: summary.firstExact,
    laterCorrections: summary.corrected,
    revealed: summary.revealed,
    unresolved: summary.unresolved,
    total: summary.total,
    transcriptOpenedAt: review ? review.session.transcript_opened_at : record.transcript_opened_at,
    transcriptOpenedBeforeFirstCheck: summary.transcriptOpenedBeforeFirstCheck,
    finishedAt: review?.session.finished_at ?? record.finished_at,
    items: summary.items.map((item) => ({
      itemId: item.itemId,
      position: item.position,
      outcome: outcomes[item.outcome],
      correctedAfterReplay: item.correctedAfterReplay,
    })),
  };
}

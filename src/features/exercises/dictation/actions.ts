"use server";

import { z } from "zod";

import { normalizeForScoring } from "@/features/exercises/dictation/normalization";
import { gradeDictation } from "@/features/exercises/dictation/scoring";
import type { SubmitDictationResult } from "@/features/exercises/dictation/types";
import { requireAuth } from "@/lib/auth/require-auth";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { getSupabaseServerClient } from "@/lib/supabase/server";

const MAX_ITEMS = 200;
const MAX_RESPONSE_CHARS = 5000;
// The LCS implementation allocates a matrix proportional to both word counts.
const MAX_LCS_CELLS = 1_000_000;
const submissionSchema = z.object({
  exerciseId: z.uuid(),
  answers: z.array(z.object({ exerciseItemId: z.uuid(), response: z.string().max(MAX_RESPONSE_CHARS) })).max(MAX_ITEMS),
});
const answerSchema = z.object({ transcript: z.string().min(1) });
const configSchema = z.object({ mode: z.literal("word_accuracy"), ignoreCase: z.boolean(), ignorePunctuation: z.boolean() });
const failure = (error: string): SubmitDictationResult => ({ ok: false, error });

export async function submitDictation(input: unknown): Promise<SubmitDictationResult> {
  const user = await requireAuth();
  const parsed = submissionSchema.safeParse(input);
  if (!parsed.success) return failure("Invalid submission.");
  const { exerciseId, answers } = parsed.data;
  const responses = new Map(answers.map(answer => [answer.exerciseItemId, answer.response]));
  if (responses.size !== answers.length) return failure("Invalid submission.");

  try {
    const session = await getSupabaseServerClient();
    const { data: exercise, error: exerciseError } = await session.from("exercises")
      .select("id, exercise_type, is_published").eq("id", exerciseId).maybeSingle();
    if (exerciseError || !exercise || exercise.exercise_type !== "dictation" || !exercise.is_published) return failure("Exercise unavailable.");
    const { data: items, error: itemsError } = await session.from("exercise_items")
      .select("id, position").eq("exercise_id", exercise.id).order("position");
    if (itemsError || !items?.length || items.length > MAX_ITEMS) return failure("Exercise unavailable.");
    const itemIds = new Set(items.map(item => item.id));
    if (answers.some(answer => !itemIds.has(answer.exerciseItemId))) return failure("Invalid submission.");

    const admin = getSupabaseAdminClient();
    const { data: keys, error: keyError } = await admin.from("answer_keys")
      .select("exercise_item_id, answer, scoring_config").in("exercise_item_id", [...itemIds]);
    if (keyError || !keys) return failure("Exercise unavailable. Please notify your teacher.");
    const keyMap = new Map(keys.map(key => [key.exercise_item_id, key]));
    const gradedItems: Extract<SubmitDictationResult, { ok: true }>["items"] = [];
    for (const item of items) {
      const key = keyMap.get(item.id);
      const answer = answerSchema.safeParse(key?.answer);
      const config = configSchema.safeParse(key?.scoring_config);
      if (!answer.success || !config.success) return failure("Exercise unavailable. Please notify your teacher.");
      const raw = responses.get(item.id) ?? "";
      const expectedWords = normalizeForScoring(answer.data.transcript, config.data);
      const responseWords = normalizeForScoring(raw, config.data);
      if (!expectedWords.length || expectedWords.length + 1 > MAX_LCS_CELLS) return failure("Exercise unavailable. Please notify your teacher.");
      if ((expectedWords.length + 1) * (responseWords.length + 1) > MAX_LCS_CELLS) return failure("Please provide a shorter response.");
      const grade = gradeDictation({ expected: answer.data.transcript, response: raw, config: config.data });
      gradedItems.push({ exerciseItemId: item.id, canonicalTranscript: answer.data.transcript, ...grade });
    }
    const score = gradedItems.reduce((sum, item) => sum + item.score, 0) / gradedItems.length;
    const now = new Date().toISOString();
    const { data: attempt, error: attemptError } = await admin.from("attempts")
      .insert({ user_id: user.id, exercise_id: exercise.id, started_at: now }).select("id").single();
    if (attemptError || !attempt) return failure("Could not save your submission.");
    const { error: answersError } = await admin.from("attempt_answers").insert(gradedItems.map(item => ({
      attempt_id: attempt.id, exercise_item_id: item.exerciseItemId,
      response: { text: responses.get(item.exerciseItemId) ?? "" },
      score: item.score, is_correct: item.isCorrect, feedback: item.diff,
    })));
    if (answersError) return failure("Could not save your submission.");
    const { data: updated, error: updateError } = await admin.from("attempts")
      .update({ submitted_at: now, score, max_score: 1 }).eq("id", attempt.id).select("id").single();
    if (updateError || !updated) return failure("Could not save your submission.");
    return { ok: true, attemptId: attempt.id, score, maxScore: 1, items: gradedItems };
  } catch {
    return failure("Could not save your submission.");
  }
}

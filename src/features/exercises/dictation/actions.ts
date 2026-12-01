"use server";

import { z } from "zod";

import { normalizeForScoring } from "@/features/exercises/dictation/normalization";
import { gradeDictation } from "@/features/exercises/dictation/scoring";
import type { SubmitDictationResult } from "@/features/exercises/dictation/types";
import { dictationReviewItemColumns, loadDictationReviewContexts } from "@/features/learning/review-context-loader";
import { requireAuth } from "@/lib/auth/require-auth";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { getSupabaseServerClient } from "@/lib/supabase/server";

const MAX_ITEMS = 200;
const MAX_RESPONSE_CHARS = 5000;
const MAX_LCS_CELLS = 1_000_000;
const MAX_TOTAL_LCS_CELLS = 2_000_000;

const submissionSchema = z.object({
  exerciseId: z.uuid(),
  submissionId: z.uuid().optional(),
  assignmentId: z.uuid().optional(),
  answers: z
    .array(z.object({ exerciseItemId: z.uuid(), response: z.string().max(MAX_RESPONSE_CHARS) }))
    .max(MAX_ITEMS),
});
const answerSchema = z.object({ transcript: z.string().min(1), explanation: z.string().nullable().optional() });
const configSchema = z.object({
  mode: z.literal("word_accuracy"),
  ignoreCase: z.boolean(),
  ignorePunctuation: z.boolean(),
});
const failure = (error: string): SubmitDictationResult => ({ ok: false, error });

export async function submitDictation(input: unknown): Promise<SubmitDictationResult> {
  const user = await requireAuth();
  const parsed = submissionSchema.safeParse(input);
  if (!parsed.success) return failure("Invalid submission.");
  const { exerciseId, answers, assignmentId } = parsed.data;
  const submissionId = parsed.data.submissionId ?? crypto.randomUUID();
  const responses = new Map(answers.map((answer) => [answer.exerciseItemId, answer.response]));
  if (responses.size !== answers.length) return failure("Invalid submission.");

  const logFailure = (stage: string) =>
    console.error(JSON.stringify({ event: "dictation_submission_failed", submissionId, stage }));

  try {
    const admin = getSupabaseAdminClient();
    const { data: prior, error: priorError } = await admin.rpc("get_dictation_submission", {
      p_submission_id: submissionId,
      p_user_id: user.id,
      p_exercise_id: exerciseId,
      p_assignment_id: (assignmentId ?? null) as unknown as string,
      p_request: answers,
    });
    if (priorError) {
      logFailure("receipt");
      return failure("Could not save your submission.");
    }
    if (prior) return prior as Extract<SubmitDictationResult, { ok: true }>;

    const session = await getSupabaseServerClient();
    if (assignmentId) {
      const { data: assignment, error } = await session
        .from("classroom_assignments")
        .select("id, exercise_id")
        .eq("id", assignmentId)
        .maybeSingle();
      if (error || !assignment || assignment.exercise_id !== exerciseId) {
        return failure("Assignment unavailable.");
      }
    }

    const { data: exercise, error: exerciseError } = await session
      .from("exercises")
      .select("id, course_id, exercise_type, is_published")
      .eq("id", exerciseId)
      .maybeSingle();
    if (
      exerciseError ||
      !exercise ||
      exercise.exercise_type !== "dictation" ||
      !exercise.is_published ||
      !exercise.course_id
    ) {
      return failure("Exercise unavailable.");
    }

    const { data: enrollment, error: enrollError } = await admin
      .from("enrollments")
      .select("id")
      .eq("user_id", user.id)
      .eq("course_id", exercise.course_id)
      .eq("status", "active")
      .maybeSingle();
    if (enrollError || !enrollment) {
      return failure("You are not enrolled in this course.");
    }

    const { data: items, error: itemsError } = await session
      .from("exercise_items")
      .select(dictationReviewItemColumns)
      .eq("exercise_id", exercise.id)
      .order("position");
    if (itemsError || !items?.length || items.length > MAX_ITEMS) return failure("Exercise unavailable.");

    const itemIds = new Set(items.map((item) => item.id));
    if (answers.some((answer) => !itemIds.has(answer.exerciseItemId))) {
      return failure("Invalid submission.");
    }

    // R6: every required dictation item must contain non-whitespace text before grading or revealing transcripts.
    if (items.some((item) => (responses.get(item.id) ?? "").trim().length === 0)) {
      return failure("Complete every dictation item before submitting.");
    }

    const { data: keys, error: keyError } = await admin
      .from("answer_keys")
      .select("exercise_item_id, answer, scoring_config")
      .in("exercise_item_id", [...itemIds]);
    if (keyError || !keys) return failure("Exercise unavailable. Please notify your teacher.");

    const keyMap = new Map(keys.map((key) => [key.exercise_item_id, key]));
    const gradedItems: Extract<SubmitDictationResult, { ok: true }>["items"] = [];
    let totalCells = 0;

    for (const item of items) {
      const key = keyMap.get(item.id);
      const answer = answerSchema.safeParse(key?.answer);
      const config = configSchema.safeParse(key?.scoring_config);
      if (!answer.success || !config.success) {
        return failure("Exercise unavailable. Please notify your teacher.");
      }
      const raw = responses.get(item.id) ?? "";
      const expectedWords = normalizeForScoring(answer.data.transcript, config.data);
      const responseWords = normalizeForScoring(raw, config.data);
      if (!expectedWords.length || expectedWords.length + 1 > MAX_LCS_CELLS) {
        return failure("Exercise unavailable. Please notify your teacher.");
      }
      const cells = (expectedWords.length + 1) * (responseWords.length + 1);
      totalCells += cells;
      if (cells > MAX_LCS_CELLS || totalCells > MAX_TOTAL_LCS_CELLS) {
        return failure("Please provide a shorter response.");
      }
      const grade = gradeDictation({ expected: answer.data.transcript, response: raw, config: config.data });
      gradedItems.push({
        exerciseItemId: item.id,
        canonicalTranscript: answer.data.transcript,
        ...grade,
      });
    }

    const score = gradedItems.reduce((sum, item) => sum + item.score, 0) / gradedItems.length;
    const result = { ok: true as const, attemptId: submissionId, score, maxScore: 1, items: gradedItems };

    const contextByItem = await loadDictationReviewContexts(admin, items);

    const { data: saved, error: saveError } = await admin.rpc("save_dictation_submission", {
      p_submission_id: submissionId,
      p_user_id: user.id,
      p_exercise_id: exercise.id,
      p_assignment_id: (assignmentId ?? null) as unknown as string,
      p_request: answers,
      p_result: result,
      p_expected: items.map((item) => {
        const key = keyMap.get(item.id)!;
        return { id: item.id, answer: key.answer, config: key.scoring_config };
      }),
      p_answers: gradedItems.map((item) => ({
        exercise_item_id: item.exerciseItemId,
        response: { text: responses.get(item.exerciseItemId) ?? "" },
        score: item.score,
        is_correct: item.isCorrect,
        feedback: item.diff,
        review_feedback: {
          mode: "dictation",
          context: contextByItem.get(item.exerciseItemId),
          transcript: item.canonicalTranscript,
          diff: item.diff,
          explanation: answerSchema.safeParse(keyMap.get(item.exerciseItemId)?.answer).data?.explanation ?? null,
        },
      })),
    });

    if (saveError || !saved) {
      logFailure("save");
      return failure("Could not save your submission.");
    }
    return saved as Extract<SubmitDictationResult, { ok: true }>;
  } catch {
    logFailure("exception");
    return failure("Could not save your submission.");
  }
}

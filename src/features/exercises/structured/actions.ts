"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { itemAnswerKeySchema } from "@/features/exercises/contracts/schemas";
import {
  gradeStructuredSubmission,
  type GradedStructuredItem,
} from "@/features/exercises/grading/grade-item";
import { loadStructuredReviewContexts, reviewItemColumns } from "@/features/learning/review-context-loader";
import { requireAuth } from "@/lib/auth/require-auth";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";
import { getSupabaseServerClient } from "@/lib/supabase/server";

const responseSchema = z.object({
  exerciseItemId: z.uuid(),
  optionId: z.string().max(120).optional(),
  text: z.string().max(5000).optional(),
});

const submissionSchema = z.object({
  exerciseId: z.uuid(),
  partId: z.uuid().optional(),
  submissionId: z.uuid().optional(),
  assignmentId: z.uuid().optional(),
  metadata: z.record(z.string(), z.unknown()).default({}),
  responses: z.array(responseSchema).max(500),
});

const saveSectionSchema = z.object({
  exerciseId: z.uuid(),
  partId: z.uuid(),
  assignmentId: z.uuid().nullable().optional(),
  responses: z.array(responseSchema).max(200),
});

const finalizeAttemptSchema = z.object({
  attemptId: z.uuid(),
  exerciseId: z.uuid(),
  assignmentId: z.uuid().nullable().optional(),
});

export type SubmitStructuredResult =
  | {
      ok: true;
      attemptId: string;
      score: number;
      maxScore: number;
      items: GradedStructuredItem[];
    }
  | { ok: false; error: string };

export type SaveStructuredSectionResult =
  | {
      ok: true;
      attemptId: string;
      exerciseVersion: number;
      savedPartIds: string[];
      remainingPartIds: string[];
      allSectionsSaved: boolean;
    }
  | { ok: false; error: string };

function hasNonWhitespaceResponse(entry: { optionId?: string; text?: string } | undefined): boolean {
  return Boolean(entry?.optionId?.trim() || entry?.text?.trim());
}

const failure = (error: string): SubmitStructuredResult => ({ ok: false, error });

/**
 * Single-submission entry point for single-part `grammar_lesson` checkpoints.
 * Multi-part `grammar_bank` exercises must use `saveStructuredSectionAction` +
 * `finalizeStructuredAttemptAction` so review remains locked until every section is persisted.
 */
export async function submitStructuredExercise(input: unknown): Promise<SubmitStructuredResult> {
  const user = await requireAuth();
  const parsed = submissionSchema.safeParse(input);
  if (!parsed.success) return failure("Invalid submission.");

  const { exerciseId, partId, assignmentId, metadata, responses } = parsed.data;
  const submissionId = parsed.data.submissionId ?? crypto.randomUUID();
  const seenItems = new Set<string>();
  for (const response of responses) {
    if (seenItems.has(response.exerciseItemId)) return failure("Invalid submission.");
    seenItems.add(response.exerciseItemId);
  }
  const receiptRequest = (partId ? { partId, responses } : responses) as Json;

  try {
    const admin = getSupabaseAdminClient();
    const { data: prior, error: priorError } = await admin.rpc("get_exercise_submission", {
      p_submission_id: submissionId,
      p_user_id: user.id,
      p_exercise_id: exerciseId,
      p_assignment_id: (assignmentId ?? null) as unknown as string,
      p_request: receiptRequest,
    });
    if (priorError) return failure("Could not save your submission.");
    if (prior) return prior as Extract<SubmitStructuredResult, { ok: true }>;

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
      !exercise.is_published ||
      !exercise.course_id ||
      exercise.exercise_type !== "grammar_lesson"
    ) {
      return failure("Exercise unavailable for single-step submission.");
    }

    const { data: enrollment } = await admin
      .from("enrollments")
      .select("id")
      .eq("user_id", user.id)
      .eq("course_id", exercise.course_id)
      .eq("status", "active")
      .maybeSingle();
    if (!enrollment) return failure("You are not enrolled in this course.");

    const { data: items, error: itemsError } = await session
      .from("exercise_items")
      .select(reviewItemColumns)
      .eq("exercise_id", exercise.id)
      .order("position")
      .order("id");
    if (itemsError || !items?.length) return failure("Exercise unavailable.");

    const allGradableItems = items.filter(
      (item): item is typeof item & { item_kind: "question" | "self_check" } =>
        item.item_kind === "question" || item.item_kind === "self_check",
    );
    if (!allGradableItems.length) {
      return failure("This exercise has no gradable items.");
    }

    const gradableIds = new Set(allGradableItems.map((item) => item.id));
    if (responses.some((response) => !gradableIds.has(response.exerciseItemId))) {
      return failure("Invalid submission.");
    }

    const responseMap = new Map(responses.map((entry) => [entry.exerciseItemId, entry]));
    if (allGradableItems.some((item) => !hasNonWhitespaceResponse(responseMap.get(item.id)))) {
      return failure("Answer every required question before submitting.");
    }

    const { data: keys, error: keyError } = await admin
      .from("answer_keys")
      .select("exercise_item_id, answer, scoring_config")
      .in(
        "exercise_item_id",
        items.map((item) => item.id),
      );
    if (keyError || !keys) return failure("Exercise unavailable. Please notify your teacher.");

    const keyMap = new Map(keys.map((key) => [key.exercise_item_id, key]));
    const itemsToGrade: Array<{
      id: string;
      itemKind: "question" | "self_check";
      answerKey: z.infer<typeof itemAnswerKeySchema>;
    }> = [];

    for (const item of allGradableItems) {
      const key = keyMap.get(item.id);
      const parsedKey = key
        ? itemAnswerKeySchema.safeParse({ answer: key.answer, scoringConfig: key.scoring_config })
        : null;
      if (!parsedKey?.success) {
        return failure("Exercise unavailable. Please notify your teacher.");
      }
      itemsToGrade.push({
        id: item.id,
        itemKind: item.item_kind,
        answerKey: parsedKey.data,
      });
    }

    const graded = gradeStructuredSubmission({ items: itemsToGrade, responses });
    const result: Extract<SubmitStructuredResult, { ok: true }> = {
      ok: true,
      attemptId: submissionId,
      score: graded.score,
      maxScore: graded.maxScore,
      items: graded.items,
    };

    const expectedSnapshot = items.map((item) => {
      const key = keyMap.get(item.id);
      return {
        id: item.id,
        kind: item.item_kind,
        answer: key?.answer ?? null,
        config: key?.scoring_config ?? null,
      };
    });

    const contexts = await loadStructuredReviewContexts(admin, exercise.id, items);
    const pAnswers = graded.items.map((item) => {
      const raw = responseMap.get(item.exerciseItemId);
      return {
        exercise_item_id: item.exerciseItemId,
        response: {
          ...(raw?.optionId !== undefined ? { optionId: raw.optionId } : {}),
          ...(raw?.text !== undefined ? { text: raw.text } : {}),
        },
        score: item.score,
        is_correct: item.isCorrect,
        feedback: { ...item.feedback, context: contexts.get(item.exerciseItemId) },
      };
    });

    const { data: saved, error: saveError } = await admin.rpc("save_exercise_submission", {
      p_submission_id: submissionId,
      p_user_id: user.id,
      p_exercise_id: exercise.id,
      p_assignment_id: (assignmentId ?? null) as unknown as string,
      p_request: receiptRequest,
      p_result: result as Json,
      p_answers: pAnswers as Json,
      p_expected: expectedSnapshot as Json,
      p_score: graded.score,
      p_max_score: graded.maxScore,
      p_metadata: metadata as Json,
      p_finalization_reason: "manual",
    });

    if (saveError || !saved) {
      return failure("Could not save your submission.");
    }

    revalidatePath("/dashboard");
    revalidatePath("/history");
    return saved as Extract<SubmitStructuredResult, { ok: true }>;
  } catch {
    return failure("Could not save your submission.");
  }
}

/**
 * Persists a single section of a multipart structured exercise (`grammar_bank` / `grammar_lesson`)
 * without grading or revealing any answer keys, accepted answers, or model answers.
 */
export async function saveStructuredSectionAction(
  input: unknown,
): Promise<SaveStructuredSectionResult> {
  const user = await requireAuth();
  const parsed = saveSectionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid section submission." };

  const { exerciseId, partId, assignmentId, responses } = parsed.data;
  const seen = new Set<string>();
  for (const entry of responses) {
    if (seen.has(entry.exerciseItemId)) return { ok: false, error: "Duplicate item in section." };
    seen.add(entry.exerciseItemId);
    if (!hasNonWhitespaceResponse(entry)) {
      return { ok: false, error: "Answer every item in this section before saving." };
    }
  }

  try {
    const admin = getSupabaseAdminClient();
    const payloadAnswers = responses.map((entry) => ({
      exerciseItemId: entry.exerciseItemId,
      response: {
        ...(entry.optionId !== undefined ? { optionId: entry.optionId } : {}),
        ...(entry.text !== undefined ? { text: entry.text } : {}),
      },
    }));

    const { data, error } = await admin.rpc("save_structured_section_progress", {
      p_user_id: user.id,
      p_exercise_id: exerciseId,
      p_assignment_id: assignmentId ?? (null as unknown as string),
      p_part_id: partId,
      p_answers: payloadAnswers as Json,
    });

    if (error || !data || typeof data !== "object" || Array.isArray(data)) {
      return {
        ok: false,
        error: error?.message || "Could not save section progress.",
      };
    }

    const row = data as Record<string, unknown>;
    revalidatePath("/dashboard");
    revalidatePath("/history");

    return {
      ok: true,
      attemptId: String(row.attemptId),
      exerciseVersion: Number(row.exerciseVersion ?? 1),
      savedPartIds: Array.isArray(row.savedPartIds) ? row.savedPartIds.map(String) : [],
      remainingPartIds: Array.isArray(row.remainingPartIds) ? row.remainingPartIds.map(String) : [],
      allSectionsSaved: Boolean(row.allSectionsSaved),
    };
  } catch {
    return { ok: false, error: "Could not save section progress." };
  }
}

/**
 * Grades and finalizes a multipart structured attempt once every required item across all
 * sections has been saved on the server, unlocking answer review.
 */
export async function finalizeStructuredAttemptAction(
  input: unknown,
): Promise<SubmitStructuredResult> {
  const user = await requireAuth();
  const parsed = finalizeAttemptSchema.safeParse(input);
  if (!parsed.success) return failure("Invalid finalization request.");

  const { attemptId, exerciseId, assignmentId } = parsed.data;

  try {
    const admin = getSupabaseAdminClient();
    const { data: attempt, error: attemptError } = await admin
      .from("attempts")
      .select("id, user_id, exercise_id, assignment_id, submitted_at, review_unlocked, metadata")
      .eq("id", attemptId)
      .maybeSingle();

    if (
      attemptError ||
      !attempt ||
      attempt.user_id !== user.id ||
      attempt.exercise_id !== exerciseId ||
      (attempt.assignment_id ?? null) !== (assignmentId ?? null)
    ) {
      return failure("Attempt unavailable.");
    }

    if (attempt.submitted_at && attempt.review_unlocked) {
      const { data: receipt } = await admin
        .from("exercise_submission_receipts")
        .select("result")
        .eq("submission_id", attemptId)
        .maybeSingle();
      if (receipt?.result) {
        return receipt.result as unknown as Extract<SubmitStructuredResult, { ok: true }>;
      }
    }

    const [{ data: items, error: itemsError }, { data: savedRows, error: savedError }, { data: keys, error: keyError }] =
      await Promise.all([
        admin
          .from("exercise_items")
          .select(reviewItemColumns)
          .eq("exercise_id", exerciseId)
          .order("position")
          .order("id"),
        admin
          .from("attempt_answers")
          .select("exercise_item_id, response")
          .eq("attempt_id", attemptId),
        admin
          .from("answer_keys")
          .select("exercise_item_id, answer, scoring_config, exercise_items!inner(exercise_id)")
          .eq("exercise_items.exercise_id", exerciseId),
      ]);

    if (itemsError || savedError || keyError || !items?.length || !savedRows || !keys) {
      return failure("Could not finalize your attempt.");
    }

    const savedMap = new Map<string, { optionId?: string; text?: string }>();
    for (const row of savedRows) {
      if (row.response && typeof row.response === "object" && !Array.isArray(row.response)) {
        const r = row.response as Record<string, unknown>;
        savedMap.set(row.exercise_item_id, {
          ...(typeof r.optionId === "string" ? { optionId: r.optionId } : {}),
          ...(typeof r.text === "string" ? { text: r.text } : {}),
        });
      }
    }

    const gradableItems = items.filter(
      (item): item is typeof item & { item_kind: "question" | "self_check" } =>
        item.item_kind === "question" || item.item_kind === "self_check",
    );

    if (gradableItems.some((item) => !hasNonWhitespaceResponse(savedMap.get(item.id)))) {
      return failure("Complete and save every section before finalizing.");
    }

    const keyMap = new Map(keys.map((key) => [key.exercise_item_id, key]));
    const itemsToGrade: Array<{
      id: string;
      itemKind: "question" | "self_check";
      answerKey: z.infer<typeof itemAnswerKeySchema>;
    }> = [];

    for (const item of gradableItems) {
      const key = keyMap.get(item.id);
      const parsedKey = key
        ? itemAnswerKeySchema.safeParse({ answer: key.answer, scoringConfig: key.scoring_config })
        : null;
      if (!parsedKey?.success) {
        return failure("Exercise unavailable. Please notify your teacher.");
      }
      itemsToGrade.push({
        id: item.id,
        itemKind: item.item_kind,
        answerKey: parsedKey.data,
      });
    }

    const responses = gradableItems.map((item) => ({
      exerciseItemId: item.id,
      ...(savedMap.get(item.id) ?? {}),
    }));

    const graded = gradeStructuredSubmission({ items: itemsToGrade, responses });
    const result: Extract<SubmitStructuredResult, { ok: true }> = {
      ok: true,
      attemptId,
      score: graded.score,
      maxScore: graded.maxScore,
      items: graded.items,
    };

    const expectedSnapshot = items.map((item) => {
      const key = keyMap.get(item.id);
      return {
        id: item.id,
        kind: item.item_kind,
        answer: key?.answer ?? null,
        config: key?.scoring_config ?? null,
      };
    });

    const contexts = await loadStructuredReviewContexts(admin, exerciseId, items);
    const pAnswers = graded.items.map((item) => ({
      exercise_item_id: item.exerciseItemId,
      response: savedMap.get(item.exerciseItemId) ?? {},
      score: item.score,
      is_correct: item.isCorrect,
      feedback: { ...item.feedback, context: contexts.get(item.exerciseItemId) },
    }));

    const { data: committed, error: commitError } = await admin.rpc(
      "commit_structured_attempt_finalization",
      {
        p_attempt_id: attemptId,
        p_user_id: user.id,
        p_expected: expectedSnapshot as Json,
        p_answers: pAnswers as Json,
        p_score: graded.score,
        p_max_score: graded.maxScore,
        p_result: result as Json,
      },
    );

    if (commitError || !committed) {
      return failure(commitError?.message || "Could not finalize your attempt.");
    }

    revalidatePath("/dashboard");
    revalidatePath("/history");
    return committed as unknown as Extract<SubmitStructuredResult, { ok: true }>;
  } catch {
    return failure("Could not finalize your attempt.");
  }
}

const studySchema = z.object({
  exerciseId: z.uuid(),
  mode: z.enum(["flashcards", "learn_theory"]),
  progress: z.record(z.string(), z.unknown()).default({}),
});

export async function recordStudyCompletion(
  input: unknown,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = await requireAuth();
  const parsed = studySchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid study record." };

  const session = await getSupabaseServerClient();
  const { error } = await session.from("study_completions").upsert(
    {
      user_id: user.id,
      exercise_id: parsed.data.exerciseId,
      mode: parsed.data.mode,
      progress: parsed.data.progress as { [key: string]: Json | undefined },
      completed_at: new Date().toISOString(),
    },
    { onConflict: "user_id,exercise_id,mode" },
  );

  if (error) return { ok: false, error: "Could not save study progress." };
  revalidatePath("/dashboard");
  revalidatePath("/learn", "layout");
  return { ok: true };
}

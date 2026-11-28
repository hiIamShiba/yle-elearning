"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { itemAnswerKeySchema } from "@/features/exercises/contracts/schemas";
import {
  gradeStructuredSubmission,
  type GradedStructuredItem,
} from "@/features/exercises/grading/grade-item";
import { requireAuth } from "@/lib/auth/require-auth";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";
import { getSupabaseServerClient } from "@/lib/supabase/server";

const submissionSchema = z.object({
  exerciseId: z.uuid(),
  partId: z.uuid().optional(),
  submissionId: z.uuid().optional(),
  assignmentId: z.uuid().optional(),
  finalizationReason: z.enum(["manual", "expired"]).default("manual"),
  metadata: z.record(z.string(), z.unknown()).default({}),
  responses: z
    .array(
      z.object({
        exerciseItemId: z.uuid(),
        optionId: z.string().max(120).optional(),
        text: z.string().max(5000).optional(),
      }),
    )
    .max(500),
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

const failure = (error: string): SubmitStructuredResult => ({ ok: false, error });

export async function submitStructuredExercise(input: unknown): Promise<SubmitStructuredResult> {
  const user = await requireAuth();
  const parsed = submissionSchema.safeParse(input);
  if (!parsed.success) return failure("Invalid submission.");

  const { exerciseId, partId, assignmentId, finalizationReason, metadata, responses } = parsed.data;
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
      p_assignment_id: assignmentId ?? null,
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
      .select("id, exercise_type, is_published")
      .eq("id", exerciseId)
      .maybeSingle();
    if (exerciseError || !exercise || !exercise.is_published || exercise.exercise_type === "dictation") {
      return failure("Exercise unavailable.");
    }

    const { data: items, error: itemsError } = await session
      .from("exercise_items")
      .select("id, part_id, position, item_kind")
      .eq("exercise_id", exercise.id)
      .order("position")
      .order("id");
    if (itemsError || !items?.length) return failure("Exercise unavailable.");

    const scopedItems = partId ? items.filter((item) => item.part_id === partId) : items;
    if (partId && !scopedItems.length) return failure("Section unavailable.");

    const gradableItems = scopedItems.filter(
      (item): item is { id: string; part_id: string | null; position: number; item_kind: "question" | "self_check" } =>
        item.item_kind === "question" || item.item_kind === "self_check",
    );
    const gradableIds = new Set(gradableItems.map((item) => item.id));
    if (responses.some((response) => !gradableIds.has(response.exerciseItemId))) {
      return failure("Invalid submission.");
    }
    if (!gradableItems.length) {
      return failure("This exercise has no gradable items.");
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

    const graded = gradeStructuredSubmission({ items: itemsToGrade, responses });
    const result: Extract<SubmitStructuredResult, { ok: true }> = {
      ok: true,
      attemptId: submissionId,
      score: graded.score,
      maxScore: graded.maxScore,
      items: graded.items,
    };

    const responseMap = new Map(responses.map((entry) => [entry.exerciseItemId, entry]));
    const expectedSnapshot = items.map((item) => {
      const key = keyMap.get(item.id);
      return {
        id: item.id,
        kind: item.item_kind,
        answer: key?.answer ?? null,
        config: key?.scoring_config ?? null,
      };
    });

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
        feedback: item.feedback,
      };
    });

    const { data: saved, error: saveError } = await admin.rpc("save_exercise_submission", {
      p_submission_id: submissionId,
      p_user_id: user.id,
      p_exercise_id: exercise.id,
      p_assignment_id: assignmentId ?? null,
      p_request: receiptRequest,
      p_result: result as Json,
      p_answers: pAnswers as Json,
      p_expected: expectedSnapshot as Json,
      p_score: graded.score,
      p_max_score: graded.maxScore,
      p_metadata: metadata as Json,
      p_finalization_reason: finalizationReason,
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

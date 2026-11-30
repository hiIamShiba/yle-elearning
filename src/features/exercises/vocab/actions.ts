"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { itemContentSchema } from "@/features/exercises/contracts/schemas";
import type { StructuredExerciseItemPayload } from "@/features/exercises/contracts/types";
import {
  acceptedAnswersForMeaning,
  buildChooseMeaningRound,
  buildTypeWordRound,
  checkTypedVocabAnswer,
  extractVocabCards,
  normalizeMeaning,
  type VocabCard,
} from "@/features/exercises/vocab/games";
import { getCompletedExerciseVersionAttempt } from "@/lib/auth/course-access";
import type { ReviewContext } from "@/features/learning/review-context";
import { requireAuth } from "@/lib/auth/require-auth";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";

const ROUND_SIZE = 10;

const startRoundSchema = z.object({
  exerciseId: z.uuid(),
  assignmentId: z.uuid().nullable().optional(),
  gameMode: z.enum(["choose_meaning", "type_word"]),
  cardIds: z.array(z.uuid()).min(1).max(100).optional(),
});

const submitRoundSchema = z.object({
  attemptId: z.uuid(),
  submissionId: z.uuid().optional(),
  responses: z
    .array(
      z.object({
        exerciseItemId: z.uuid(),
        selectedOptionId: z.uuid().optional(),
        text: z.string().max(500).optional(),
      }),
    )
    .min(1)
    .max(100),
});

export type ChooseMeaningPrompt = {
  exerciseItemId: string;
  headword: string;
  ipa: string | null;
  partOfSpeech: string | null;
  options: Array<{ optionId: string; meaningVi: string }>;
};

export type TypeWordPrompt = {
  exerciseItemId: string;
  meaningVi: string;
  partOfSpeech: string | null;
  hasIrregularForms: boolean;
};

export type StartVocabRoundResult =
  | {
      ok: true;
      eligible: true;
      attemptId: string;
      gameMode: "choose_meaning";
      prompts: ChooseMeaningPrompt[];
    }
  | {
      ok: true;
      eligible: true;
      attemptId: string;
      gameMode: "type_word";
      prompts: TypeWordPrompt[];
    }
  | {
      ok: true;
      eligible: false;
      reason: string;
    }
  | { ok: false; error: string };

export type GradedVocabItem = {
  exerciseItemId: string;
  isCorrect: boolean;
  score: number;
  expectedLabel: string;
  acceptedAnswers: string[];
};

export type SubmitVocabResult =
  | {
      ok: true;
      attemptId: string;
      score: number;
      maxScore: number;
      items: GradedVocabItem[];
    }
  | { ok: false; error: string };

async function loadVocabCardsAsService(
  admin: ReturnType<typeof getSupabaseAdminClient>,
  exerciseId: string,
): Promise<VocabCard[] | null> {
  const { data: rawItems, error } = await admin
    .from("exercise_items")
    .select("id, part_id, stable_key, position, item_kind, prompt, content, source_ref")
    .eq("exercise_id", exerciseId)
    .order("position")
    .order("id");

  if (error || !rawItems?.length) return null;

  const parsedPayloads: StructuredExerciseItemPayload[] = [];
  for (const row of rawItems) {
    const content = itemContentSchema.safeParse(row.content);
    if (!content.success || content.data.kind !== "study_card") return null;
    parsedPayloads.push({
      id: row.id,
      partId: row.part_id,
      stableKey: row.stable_key,
      position: row.position,
      itemKind: "study_card",
      prompt: row.prompt,
      content: content.data,
      sourceRef: null,
      optionImages: {},
    });
  }
  return extractVocabCards(parsedPayloads);
}

/**
 * Starts a server-backed scored vocabulary round without exposing expected answers,
 * card mappings, or accepted word lists in the client payload.
 */
export async function startVocabGameRoundAction(input: unknown): Promise<StartVocabRoundResult> {
  const user = await requireAuth();
  const parsed = startRoundSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid vocabulary round request." };

  const { exerciseId, assignmentId, gameMode, cardIds } = parsed.data;
  const admin = getSupabaseAdminClient();

  const { data: exercise, error: exError } = await admin
    .from("exercises")
    .select("id, course_id, exercise_type, is_published, content_revision")
    .eq("id", exerciseId)
    .maybeSingle();

  if (
    exError ||
    !exercise ||
    !exercise.is_published ||
    !exercise.course_id ||
    exercise.exercise_type !== "vocab_deck"
  ) {
    return { ok: false, error: "Vocabulary deck unavailable." };
  }

  const { data: enrollment } = await admin
    .from("enrollments")
    .select("id")
    .eq("user_id", user.id)
    .eq("course_id", exercise.course_id)
    .eq("status", "active")
    .maybeSingle();
  if (!enrollment) {
    return { ok: false, error: "You are not enrolled in this course." };
  }

  if (assignmentId) {
    const { data: assignment } = await admin
      .from("classroom_assignments")
      .select("id, exercise_id, group_id, classroom_groups!inner(course_id)")
      .eq("id", assignmentId)
      .maybeSingle();
    const groupCourseId = assignment?.classroom_groups
      ? Array.isArray(assignment.classroom_groups)
        ? assignment.classroom_groups[0]?.course_id
        : assignment.classroom_groups.course_id
      : undefined;
    if (!assignment || assignment.exercise_id !== exercise.id || groupCourseId !== exercise.course_id) {
      return { ok: false, error: "Assignment unavailable." };
    }
    const { data: member } = await admin
      .from("classroom_members")
      .select("group_id")
      .eq("group_id", assignment.group_id)
      .eq("student_id", user.id)
      .maybeSingle();
    if (!member) {
      return { ok: false, error: "Assignment unavailable." };
    }
  }

  const cards = await loadVocabCardsAsService(admin, exercise.id);
  if (!cards?.length) return { ok: false, error: "Vocabulary deck has invalid card data." };

  let uniqueCardIds: string[] | undefined;
  if (cardIds) {
    uniqueCardIds = [...new Set(cardIds)];
    const cardIdSet = new Set(cards.map((card) => card.id));
    if (uniqueCardIds.some((id) => !cardIdSet.has(id))) {
      return { ok: false, error: "Invalid vocabulary cards selected." };
    }
    const requiredRoundSize = Math.min(cards.length, ROUND_SIZE);
    if (uniqueCardIds.length < requiredRoundSize) {
      const priorCompletion = await getCompletedExerciseVersionAttempt(
        user.id,
        exercise.id,
        exercise.content_revision,
        admin,
      );
      if (!priorCompletion) {
        return {
          ok: false,
          error: `Select at least ${requiredRoundSize} card(s) to complete a full round first.`,
        };
      }
    }
  }

  if (gameMode === "choose_meaning") {
    const round = buildChooseMeaningRound(cards, { cardIds: uniqueCardIds, roundSize: ROUND_SIZE });
    if (!round.eligible) {
      return { ok: true, eligible: false, reason: round.reason };
    }

    const optionMappings: Record<string, Record<string, string>> = {};
    const prompts: ChooseMeaningPrompt[] = round.questions.map((question) => {
      const mapping: Record<string, string> = {};
      const options = question.options.map((opt) => {
        const optionId = crypto.randomUUID();
        mapping[optionId] = opt.cardId;
        return { optionId, meaningVi: opt.meaningVi };
      });
      optionMappings[question.itemId] = mapping;
      return {
        exerciseItemId: question.itemId,
        headword: question.headword,
        ipa: question.ipa,
        partOfSpeech: question.partOfSpeech,
        options,
      };
    });

    const { data: attempt, error: attemptError } = await admin
      .from("attempts")
      .insert({
        user_id: user.id,
        exercise_id: exercise.id,
        course_id: exercise.course_id,
        assignment_id: assignmentId ?? null,
        exercise_version: exercise.content_revision,
        is_completed: false,
        review_unlocked: false,
        metadata: { runner: "vocab_game", gameMode } as Json,
      })
      .select("id")
      .single();

    if (attemptError || !attempt) {
      return { ok: false, error: "Could not start vocabulary round." };
    }

    const { error: sessionError } = await admin.from("vocab_game_sessions").insert({
      attempt_id: attempt.id,
      user_id: user.id,
      exercise_id: exercise.id,
      game_mode: gameMode,
      prompt_item_ids: prompts.map((p) => p.exerciseItemId),
      option_mappings: optionMappings as Exclude<Json, null>,
    });

    if (sessionError) {
      return { ok: false, error: "Could not start vocabulary round." };
    }

    return {
      ok: true,
      eligible: true,
      attemptId: attempt.id,
      gameMode: "choose_meaning",
      prompts,
    };
  }

  const questions = buildTypeWordRound(cards, { cardIds: uniqueCardIds, roundSize: ROUND_SIZE });
  if (!questions.length) {
    return { ok: false, error: "No vocabulary cards available for this round." };
  }

  const prompts: TypeWordPrompt[] = questions.map((q) => ({
    exerciseItemId: q.itemId,
    meaningVi: q.meaningVi,
    partOfSpeech: q.partOfSpeech,
    hasIrregularForms: Boolean(q.irregularForms),
  }));

  const { data: attempt, error: attemptError } = await admin
    .from("attempts")
    .insert({
      user_id: user.id,
      exercise_id: exercise.id,
      course_id: exercise.course_id,
      assignment_id: assignmentId ?? null,
      exercise_version: exercise.content_revision,
      is_completed: false,
      review_unlocked: false,
      metadata: { runner: "vocab_game", gameMode } as Json,
    })
    .select("id")
    .single();

  if (attemptError || !attempt) {
    return { ok: false, error: "Could not start vocabulary round." };
  }

  const { error: sessionError } = await admin.from("vocab_game_sessions").insert({
    attempt_id: attempt.id,
    user_id: user.id,
    exercise_id: exercise.id,
    game_mode: gameMode,
    prompt_item_ids: prompts.map((p) => p.exerciseItemId),
    option_mappings: {} as Exclude<Json, null>,
  });

  if (sessionError) {
    return { ok: false, error: "Could not start vocabulary round." };
  }

  return {
    ok: true,
    eligible: true,
    attemptId: attempt.id,
    gameMode: "type_word",
    prompts,
  };
}

const failure = (error: string): SubmitVocabResult => ({ ok: false, error });

export async function submitVocabGameResult(input: unknown): Promise<SubmitVocabResult> {
  const user = await requireAuth();
  const parsed = submitRoundSchema.safeParse(input);
  if (!parsed.success) return failure("Invalid vocabulary round submission.");

  const { attemptId, responses } = parsed.data;
  const seen = new Set<string>();
  for (const response of responses) {
    if (seen.has(response.exerciseItemId)) return failure("Duplicate item in round.");
    seen.add(response.exerciseItemId);
  }

  try {
    const admin = getSupabaseAdminClient();

    const { data: attempt, error: attemptError } = await admin
      .from("attempts")
      .select("id, user_id, exercise_id, course_id, assignment_id, submitted_at, review_unlocked, exercise_version")
      .eq("id", attemptId)
      .maybeSingle();

    if (attemptError || !attempt || attempt.user_id !== user.id) {
      return failure("Vocabulary round unavailable.");
    }

    if (attempt.submitted_at && attempt.review_unlocked) {
      const { data: receipt } = await admin
        .from("exercise_submission_receipts")
        .select("result")
        .eq("submission_id", attemptId)
        .maybeSingle();
      if (receipt?.result) {
        return receipt.result as unknown as Extract<SubmitVocabResult, { ok: true }>;
      }
    }

    if (attempt.submitted_at) {
      return failure("Vocabulary round already submitted.");
    }

    const { data: session, error: sessionError } = await admin
      .from("vocab_game_sessions")
      .select("attempt_id, user_id, exercise_id, game_mode, prompt_item_ids, option_mappings")
      .eq("attempt_id", attemptId)
      .maybeSingle();

    if (sessionError || !session || session.user_id !== user.id || session.exercise_id !== attempt.exercise_id) {
      return failure("Vocabulary round session not found.");
    }

    const { data: exercise } = await admin
      .from("exercises")
      .select("id, course_id, exercise_type, is_published, content_revision")
      .eq("id", session.exercise_id)
      .maybeSingle();

    if (
      !exercise ||
      !exercise.is_published ||
      !exercise.course_id ||
      exercise.exercise_type !== "vocab_deck"
    ) {
      return failure("Vocabulary deck unavailable.");
    }

    if (exercise.content_revision !== attempt.exercise_version) {
      return failure("This deck was updated after your round started. Start a new round.");
    }

    const { data: enrollment } = await admin
      .from("enrollments")
      .select("id")
      .eq("user_id", user.id)
      .eq("course_id", exercise.course_id)
      .eq("status", "active")
      .maybeSingle();
    if (!enrollment) {
      return failure("You are not enrolled in this course.");
    }

    const requiredIds = session.prompt_item_ids;
    const responseByItem = new Map(responses.map((entry) => [entry.exerciseItemId, entry]));
    if (
      requiredIds.length === 0 ||
      responses.length !== requiredIds.length ||
      requiredIds.some((id) => !responseByItem.has(id))
    ) {
      return failure("Complete every prompt in this round before submitting.");
    }

    const cards = await loadVocabCardsAsService(admin, exercise.id);
    if (!cards?.length) return failure("Vocabulary deck has invalid card data.");
    const cardById = new Map(cards.map((card) => [card.id, card]));

    const optionMappings =
      session.option_mappings &&
      typeof session.option_mappings === "object" &&
      !Array.isArray(session.option_mappings)
        ? (session.option_mappings as Record<string, Record<string, string>>)
        : {};

    const gradedItems: GradedVocabItem[] = [];
    const rpcAnswers: Array<{
      exercise_item_id: string;
      response: Exclude<Json, null>;
      score: number;
      is_correct: boolean;
      feedback: Exclude<Json, null>;
    }> = [];

    for (const [index, itemId] of requiredIds.entries()) {
      const promptCard = cardById.get(itemId);
      const entry = responseByItem.get(itemId)!;
      if (!promptCard) return failure("Invalid item in vocabulary round.");

      const context: ReviewContext = {
        position: index + 1,
        prompt: session.game_mode === "choose_meaning" ? "Choose the meaning" : "Type the English word",
        stem: session.game_mode === "choose_meaning" ? promptCard.headword : promptCard.meaningVi,
        guidance: promptCard.partOfSpeech,
      };

      if (session.game_mode === "choose_meaning") {
        const mapping = optionMappings[itemId] ?? {};
        context.options = Object.entries(mapping).flatMap(([id, cardId]) => {
          const card = cardById.get(cardId);
          return card ? [{ id, label: card.meaningVi }] : [];
        });
        const mappedCardId = entry.selectedOptionId ? mapping[entry.selectedOptionId] : undefined;
        const chosenCard = mappedCardId ? cardById.get(mappedCardId) : undefined;
        if (!chosenCard) {
          return failure("Select an option for every prompt in this round.");
        }
        const isCorrect =
          normalizeMeaning(chosenCard.meaningVi) === normalizeMeaning(promptCard.meaningVi);
        const score = isCorrect ? 1 : 0;
        gradedItems.push({
          exerciseItemId: promptCard.id,
          isCorrect,
          score,
          expectedLabel: promptCard.meaningVi,
          acceptedAnswers: [promptCard.meaningVi],
        });
        rpcAnswers.push({
          exercise_item_id: promptCard.id,
          response: { optionId: chosenCard.meaningVi },
          score,
          is_correct: isCorrect,
          feedback: {
            mode: "exact_option",
            selectedOptionId: chosenCard.meaningVi,
            correctOptionId: promptCard.meaningVi,
            explanation: promptCard.headword,
            context,
          },
        });
      } else {
        const rawText = entry.text ?? "";
        if (!rawText.trim()) {
          return failure("Enter an answer for every prompt in this round.");
        }
        const acceptedAnswers = acceptedAnswersForMeaning(cards, promptCard);
        const isCorrect = checkTypedVocabAnswer(rawText, acceptedAnswers);
        const score = isCorrect ? 1 : 0;
        gradedItems.push({
          exerciseItemId: promptCard.id,
          isCorrect,
          score,
          expectedLabel: promptCard.headword,
          acceptedAnswers,
        });
        rpcAnswers.push({
          exercise_item_id: promptCard.id,
          response: { text: rawText },
          score,
          is_correct: isCorrect,
          feedback: {
            mode: "normalized_text",
            responseText: rawText,
            acceptedAnswers,
            explanation: promptCard.meaningVi,
            context,
          },
        });
      }
    }

    const score = gradedItems.reduce((sum, item) => sum + item.score, 0);
    const maxScore = gradedItems.length;
    const result: Extract<SubmitVocabResult, { ok: true }> = {
      ok: true,
      attemptId,
      score,
      maxScore,
      items: gradedItems,
    };

    const { data: committed, error: rpcError } = await admin.rpc("commit_vocab_game_submission", {
      p_attempt_id: attemptId,
      p_user_id: user.id,
      p_request: { gameMode: session.game_mode, responses } as Exclude<Json, null>,
      p_result: result as Exclude<Json, null>,
      p_answers: rpcAnswers as unknown as Json,
      p_score: score,
      p_max_score: maxScore,
    });

    if (rpcError) {
      return failure("Could not save your vocabulary round.");
    }

    revalidatePath("/dashboard");
    revalidatePath("/history");
    return (committed ?? result) as Extract<SubmitVocabResult, { ok: true }>;
  } catch {
    return failure("Could not save your vocabulary round.");
  }
}

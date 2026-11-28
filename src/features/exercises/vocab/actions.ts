"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { itemContentSchema } from "@/features/exercises/contracts/schemas";
import {
  acceptedAnswersForMeaning,
  checkTypedVocabAnswer,
  extractVocabCards,
  normalizeMeaning,
  type VocabCard,
} from "@/features/exercises/vocab/games";
import type { StructuredExerciseItemPayload } from "@/features/exercises/contracts/types";
import { requireAuth } from "@/lib/auth/require-auth";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";
import { getSupabaseServerClient } from "@/lib/supabase/server";

const vocabSubmissionSchema = z.object({
  exerciseId: z.uuid(),
  submissionId: z.uuid().optional(),
  gameMode: z.enum(["choose_meaning", "type_word"]),
  responses: z
    .array(
      z.object({
        exerciseItemId: z.uuid(),
        selectedCardId: z.uuid().optional(),
        text: z.string().max(500).optional(),
      }),
    )
    .min(1)
    .max(100),
});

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

const failure = (error: string): SubmitVocabResult => ({ ok: false, error });

export async function submitVocabGameResult(input: unknown): Promise<SubmitVocabResult> {
  const user = await requireAuth();
  const parsed = vocabSubmissionSchema.safeParse(input);
  if (!parsed.success) return failure("Invalid vocabulary round submission.");

  const { exerciseId, gameMode, responses } = parsed.data;
  const submissionId = parsed.data.submissionId ?? crypto.randomUUID();
  const seen = new Set<string>();
  for (const response of responses) {
    if (seen.has(response.exerciseItemId)) return failure("Duplicate item in round.");
    seen.add(response.exerciseItemId);
  }

  try {
    const admin = getSupabaseAdminClient();
    const { data: prior, error: priorError } = await admin.rpc("get_exercise_submission", {
      p_submission_id: submissionId,
      p_user_id: user.id,
      p_exercise_id: exerciseId,
      p_assignment_id: null,
      p_request: { gameMode, responses } as Json,
    });
    if (priorError) return failure("Could not save your round result.");
    if (prior) return prior as Extract<SubmitVocabResult, { ok: true }>;

    const session = await getSupabaseServerClient();
    const { data: exercise, error: exerciseError } = await session
      .from("exercises")
      .select("id, exercise_type, is_published")
      .eq("id", exerciseId)
      .maybeSingle();

    if (exerciseError || !exercise || !exercise.is_published || exercise.exercise_type !== "vocab_deck") {
      return failure("Vocabulary deck unavailable.");
    }

    const { data: rawItems, error: itemsError } = await session
      .from("exercise_items")
      .select("id, part_id, stable_key, position, item_kind, prompt, content, source_ref")
      .eq("exercise_id", exercise.id)
      .order("position")
      .order("id");

    if (itemsError || !rawItems?.length) {
      return failure("Vocabulary deck unavailable.");
    }

    const parsedPayloads: StructuredExerciseItemPayload[] = [];
    for (const row of rawItems) {
      const content = itemContentSchema.safeParse(row.content);
      if (!content.success || content.data.kind !== "study_card") {
        return failure("Vocabulary deck has invalid card data.");
      }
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

    const cards: VocabCard[] = extractVocabCards(parsedPayloads);
    const cardById = new Map(cards.map((card) => [card.id, card]));

    if (responses.some((entry) => !cardById.has(entry.exerciseItemId))) {
      return failure("Invalid item in vocabulary round.");
    }

    const gradedItems: GradedVocabItem[] = [];
    const pAnswers: Array<{
      exercise_item_id: string;
      response: Json;
      score: number;
      is_correct: boolean;
      feedback: Json;
    }> = [];

    for (const entry of responses) {
      const promptCard = cardById.get(entry.exerciseItemId)!;

      if (gameMode === "choose_meaning") {
        const chosenCard = entry.selectedCardId ? cardById.get(entry.selectedCardId) : undefined;
        const isCorrect = Boolean(
          chosenCard && normalizeMeaning(chosenCard.meaningVi) === normalizeMeaning(promptCard.meaningVi),
        );
        const score = isCorrect ? 1 : 0;
        gradedItems.push({
          exerciseItemId: promptCard.id,
          isCorrect,
          score,
          expectedLabel: promptCard.meaningVi,
          acceptedAnswers: [promptCard.meaningVi],
        });
        pAnswers.push({
          exercise_item_id: promptCard.id,
          response: { optionId: chosenCard?.meaningVi ?? "" },
          score,
          is_correct: isCorrect,
          feedback: {
            mode: "exact_option",
            selectedOptionId: chosenCard?.meaningVi ?? null,
            correctOptionId: promptCard.meaningVi,
            explanation: promptCard.headword,
          },
        });
      } else {
        const acceptedAnswers = acceptedAnswersForMeaning(cards, promptCard);
        const rawText = entry.text ?? "";
        const isCorrect = checkTypedVocabAnswer(rawText, acceptedAnswers);
        const score = isCorrect ? 1 : 0;
        gradedItems.push({
          exerciseItemId: promptCard.id,
          isCorrect,
          score,
          expectedLabel: promptCard.headword,
          acceptedAnswers,
        });
        pAnswers.push({
          exercise_item_id: promptCard.id,
          response: { text: rawText },
          score,
          is_correct: isCorrect,
          feedback: {
            mode: "normalized_text",
            responseText: rawText,
            acceptedAnswers,
            explanation: promptCard.meaningVi,
          },
        });
      }
    }

    const score = gradedItems.reduce((sum, item) => sum + item.score, 0);
    const maxScore = gradedItems.length;
    const result: Extract<SubmitVocabResult, { ok: true }> = {
      ok: true,
      attemptId: submissionId,
      score,
      maxScore,
      items: gradedItems,
    };

    const expectedSnapshot = rawItems.map((row) => ({
      id: row.id,
      kind: row.item_kind,
      answer: null,
      config: null,
    }));

    const { data: saved, error: saveError } = await admin.rpc("save_exercise_submission", {
      p_submission_id: submissionId,
      p_user_id: user.id,
      p_exercise_id: exercise.id,
      p_assignment_id: null,
      p_request: { gameMode, responses } as Json,
      p_result: result as Json,
      p_answers: pAnswers as Json,
      p_expected: expectedSnapshot as Json,
      p_score: score,
      p_max_score: maxScore,
      p_metadata: { gameMode } as Json,
      p_finalization_reason: "manual",
    });

    if (saveError || !saved) {
      return failure("Could not save your vocabulary round.");
    }

    revalidatePath("/dashboard");
    revalidatePath("/history");
    return saved as Extract<SubmitVocabResult, { ok: true }>;
  } catch {
    return failure("Could not save your vocabulary round.");
  }
}

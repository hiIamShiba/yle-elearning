import "server-only";

import { cache } from "react";
import { notFound } from "next/navigation";
import { z } from "zod";
import { itemContentSchema } from "@/features/exercises/contracts/schemas";
import {
  assembleStructuredPartsAndItems,
  type ResolvedStructuredMediaLink,
} from "@/features/exercises/structured/assemble";
import type {
  StructuredExercisePayload,
} from "@/features/exercises/contracts/types";
import { isKnownExerciseType, type StructuredExerciseType } from "@/features/exercises/registry";
import { normalizeMeaning } from "@/features/exercises/vocab/games";
import { requireAuth } from "@/lib/auth/require-auth";
import { loadVisibleMediaPlayback } from "@/lib/media/playback";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { getSupabaseServerClient } from "@/lib/supabase/server";

// Dispatch and the runner share this RLS-checked row only within the current render.
export const loadPublishedExercise = cache(async (exerciseId: string) => {
  await requireAuth();
  if (!z.uuid().safeParse(exerciseId).success) notFound();
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase
    .from("exercises")
    .select("id, course_id, skill_id, slug, title, exercise_type, instructions, difficulty, settings, is_published, content_revision")
    .eq("id", exerciseId)
    .maybeSingle();
  if (error || !data || !data.is_published) notFound();
  return data;
});

export type VocabWorkspaceMeta = {
  exerciseId: string;
  slug: string;
  title: string;
  instructions: string | null;
  difficulty: string | null;
  totalWords: number;
  chooseMeaningEligible: boolean;
  chooseMeaningReason: string | null;
};

/**
 * Loads minimal metadata for scored vocabulary game modes without shipping
 * study_card meanings, headwords, or answer mappings to the browser.
 */
export async function loadVocabWorkspaceMeta(exerciseId: string): Promise<VocabWorkspaceMeta> {
  const exercise = await loadPublishedExercise(exerciseId);
  if (exercise.exercise_type !== "vocab_deck") notFound();
  const supabase = await getSupabaseServerClient();

  const { data: rawItems, error: itemsError } = await supabase
    .from("exercise_items")
    .select("id, content")
    .eq("exercise_id", exercise.id)
    .eq("item_kind", "study_card");

  if (itemsError || !rawItems?.length) notFound();

  const distinctMeanings = new Set<string>();
  for (const row of rawItems) {
    const parsed = itemContentSchema.safeParse(row.content);
    if (parsed.success && parsed.data.kind === "study_card") {
      distinctMeanings.add(normalizeMeaning(parsed.data.meaningVi));
    }
  }
  const chooseMeaningEligible = distinctMeanings.size >= 2;
  const chooseMeaningReason = chooseMeaningEligible
    ? null
    : "This deck needs at least two distinct Vietnamese meanings for Choose the meaning. Use Flashcards or Type the word instead.";

  return {
    exerciseId: exercise.id,
    slug: exercise.slug,
    title: exercise.title,
    instructions: exercise.instructions,
    difficulty: exercise.difficulty,
    totalWords: rawItems.length,
    chooseMeaningEligible,
    chooseMeaningReason,
  };
}

export async function loadStructuredExercise(exerciseId: string): Promise<StructuredExercisePayload> {
  const exercise = await loadPublishedExercise(exerciseId);
  if (exercise.exercise_type === "dictation" || !isKnownExerciseType(exercise.exercise_type)) notFound();
  const supabase = await getSupabaseServerClient();

  const [partsResult, itemsResult, linksResult] = await Promise.all([
    supabase
      .from("exercise_parts")
      .select("id, part_key, position, title, instructions, stimulus, metadata")
      .eq("exercise_id", exercise.id)
      .order("position"),
    supabase
      .from("exercise_items")
      .select("id, part_id, stable_key, position, item_kind, prompt, content, source_ref")
      .eq("exercise_id", exercise.id)
      .order("position"),
    supabase
      .from("exercise_media_links")
      .select("id, part_id, exercise_item_id, media_asset_id, role, slot_key, alt_text")
      .eq("exercise_id", exercise.id),
  ]);

  if (partsResult.error || itemsResult.error || linksResult.error) notFound();
  const rawParts = partsResult.data ?? [];
  const rawItems = itemsResult.data ?? [];
  const rawLinks = linksResult.data ?? [];
  if (!rawParts.length || !rawItems.length) notFound();

  // Only key presence is verified here; never select answer or scoring_config in a student load.
  const gradedIds = rawItems
    .filter((item) => item.item_kind === "question" || item.item_kind === "self_check")
    .map((item) => item.id);
  async function verifyKeys() {
    if (!gradedIds.length) return;
    const admin = getSupabaseAdminClient();
    const { data: keys, error: keyError } = await admin
      .from("answer_keys")
      .select("exercise_item_id")
      .in("exercise_item_id", gradedIds);
    if (keyError || !keys || keys.length !== gradedIds.length) notFound();
  }

  const [resolvedUrls] = await Promise.all([
    loadVisibleMediaPlayback(rawLinks.map((link) => link.media_asset_id)).catch(() => notFound()),
    verifyKeys(),
  ]);

  const resolvedLinks: ResolvedStructuredMediaLink[] = rawLinks.map((link) => {
    const urlInfo = resolvedUrls.get(link.media_asset_id);
    if (!urlInfo) notFound();
    const role =
      link.role === "part_audio" || link.role === "stimulus_image" || link.role === "option_image"
        ? link.role
        : notFound();
    return {
      partId: link.part_id,
      itemId: link.exercise_item_id,
      asset: {
        mediaAssetId: link.media_asset_id,
        role,
        slotKey: link.slot_key,
        altText: link.alt_text,
        url: urlInfo.url,
        expiresAt: urlInfo.expiresAt,
        durationMs: urlInfo.durationMs,
      },
    };
  });

  const assembled = assembleStructuredPartsAndItems({
    rawParts,
    rawItems,
    resolvedLinks,
  });
  if (!assembled.ok) notFound();

  const settings =
    exercise.settings && typeof exercise.settings === "object" && !Array.isArray(exercise.settings)
      ? (exercise.settings as Record<string, unknown>)
      : {};

  return {
    exerciseId: exercise.id,
    slug: exercise.slug,
    title: exercise.title,
    exerciseType: exercise.exercise_type as StructuredExerciseType,
    instructions: exercise.instructions,
    difficulty: exercise.difficulty,
    settings,
    parts: assembled.parts,
    items: assembled.items,
  };
}

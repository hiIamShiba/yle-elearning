import "server-only";

import { notFound } from "next/navigation";
import { z } from "zod";
import { itemContentSchema, partStimulusSchema, sourceRefSchema } from "@/features/exercises/contracts/schemas";
import type {
  ResolvedMediaAsset,
  StructuredExerciseItemPayload,
  StructuredExercisePartPayload,
  StructuredExercisePayload,
} from "@/features/exercises/contracts/types";
import { isKnownExerciseType, type StructuredExerciseType } from "@/features/exercises/registry";
import { normalizeMeaning } from "@/features/exercises/vocab/games";
import { requireAuth } from "@/lib/auth/require-auth";
import { createPlaybackUrl } from "@/lib/media/actions";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { getSupabaseServerClient } from "@/lib/supabase/server";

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
  await requireAuth();
  if (!z.uuid().safeParse(exerciseId).success) notFound();

  const supabase = await getSupabaseServerClient();
  const { data: exercise, error: exerciseError } = await supabase
    .from("exercises")
    .select("id, slug, title, exercise_type, instructions, difficulty, is_published")
    .eq("id", exerciseId)
    .maybeSingle();

  if (
    exerciseError ||
    !exercise ||
    !exercise.is_published ||
    exercise.exercise_type !== "vocab_deck"
  ) {
    notFound();
  }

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
  await requireAuth();
  if (!z.uuid().safeParse(exerciseId).success) notFound();

  const supabase = await getSupabaseServerClient();
  const { data: exercise, error: exerciseError } = await supabase
    .from("exercises")
    .select("id, slug, title, exercise_type, instructions, difficulty, settings, is_published")
    .eq("id", exerciseId)
    .maybeSingle();

  if (
    exerciseError ||
    !exercise ||
    !exercise.is_published ||
    exercise.exercise_type === "dictation" ||
    !isKnownExerciseType(exercise.exercise_type)
  ) {
    notFound();
  }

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
  if (gradedIds.length > 0) {
    const admin = getSupabaseAdminClient();
    const { data: keys, error: keyError } = await admin
      .from("answer_keys")
      .select("exercise_item_id")
      .in("exercise_item_id", gradedIds);
    if (keyError || !keys || keys.length !== gradedIds.length) notFound();
  }

  const uniqueAssetIds = [...new Set(rawLinks.map((link) => link.media_asset_id))];
  const resolvedUrls = new Map<string, { url: string; expiresAt: string; durationMs: number | null }>();
  for (const assetId of uniqueAssetIds) {
    let playback: Awaited<ReturnType<typeof createPlaybackUrl>>;
    try {
      playback = await createPlaybackUrl(assetId);
    } catch {
      notFound();
    }
    if (!playback.ok) notFound();
    resolvedUrls.set(assetId, {
      url: playback.url,
      expiresAt: playback.expiresAt,
      durationMs: playback.durationMs,
    });
  }

  const resolvedLinks: Array<{
    partId: string | null;
    itemId: string | null;
    asset: ResolvedMediaAsset;
  }> = rawLinks.map((link) => {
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

  const parts: StructuredExercisePartPayload[] = rawParts.map((part) => {
    const parsedStimulus = partStimulusSchema.safeParse(part.stimulus);
    const stimulus = parsedStimulus.success ? parsedStimulus.data : { kind: "none" as const };
    const metadata =
      part.metadata && typeof part.metadata === "object" && !Array.isArray(part.metadata)
        ? (part.metadata as Record<string, unknown>)
        : {};
    const audio =
      resolvedLinks.find((link) => link.partId === part.id && link.asset.role === "part_audio")?.asset ?? null;
    const stimulusImage =
      resolvedLinks.find((link) => link.partId === part.id && link.asset.role === "stimulus_image")?.asset ?? null;
    return {
      id: part.id,
      partKey: part.part_key,
      position: part.position,
      title: part.title,
      instructions: part.instructions,
      stimulus,
      metadata,
      audio,
      stimulusImage,
    };
  });

  const items: StructuredExerciseItemPayload[] = rawItems.map((item) => {
    const parsedContent = itemContentSchema.safeParse(item.content);
    if (!parsedContent.success) notFound();
    const parsedRef = item.source_ref ? sourceRefSchema.safeParse(item.source_ref) : null;
    const itemKind =
      item.item_kind === "question" ||
      item.item_kind === "study_card" ||
      item.item_kind === "theory_block" ||
      item.item_kind === "self_check"
        ? item.item_kind
        : notFound();

    const optionImages: Record<string, ResolvedMediaAsset> = {};
    for (const link of resolvedLinks) {
      if (link.itemId === item.id && link.asset.role === "option_image") {
        optionImages[link.asset.slotKey] = link.asset;
      }
    }

    return {
      id: item.id,
      partId: item.part_id,
      stableKey: item.stable_key,
      position: item.position,
      itemKind,
      prompt: item.prompt,
      content: parsedContent.data,
      sourceRef: parsedRef?.success ? parsedRef.data : null,
      optionImages,
    };
  });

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
    parts,
    items,
  };
}

import "server-only";

import { notFound } from "next/navigation";
import { z } from "zod";

import type { DictationExercisePayload } from "@/features/exercises/dictation/types";
import { requireAuth } from "@/lib/auth/require-auth";
import { createPlaybackUrl } from "@/lib/media/actions";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { getSupabaseServerClient } from "@/lib/supabase/server";

/** The service-role reads are scoped to a previously authenticated, visible exercise. */
export async function loadDictationExercise(exerciseId: string): Promise<DictationExercisePayload> {
  await requireAuth();
  if (!z.uuid().safeParse(exerciseId).success) notFound();

  const supabase = await getSupabaseServerClient();
  const { data: exercise, error: exerciseError } = await supabase.from("exercises")
    .select("id, slug, title, instructions, exercise_type, is_published")
    .eq("id", exerciseId).eq("exercise_type", "dictation").maybeSingle();
  if (exerciseError || !exercise || exercise.exercise_type !== "dictation" || !exercise.is_published) notFound();

  const admin = getSupabaseAdminClient();
  const { data: items, error: itemError } = await admin.from("exercise_items")
    .select("id, position, prompt, media_segment_id")
    .eq("exercise_id", exercise.id).order("position");
  if (itemError || !items?.length || items.some(item => !item.media_segment_id)) notFound();

  const segmentIds = items.flatMap(item => item.media_segment_id ? [item.media_segment_id] : []);
  const { data: segments, error: segmentError } = await admin.from("media_segments")
    .select("id, media_asset_id, start_ms, end_ms").in("id", segmentIds);
  if (segmentError || !segments) notFound();
  const segmentMap = new Map(segments.map(segment => [segment.id, segment]));
  if (items.some(item => !item.media_segment_id || !segmentMap.has(item.media_segment_id))) notFound();

  const assetIds = [...new Set(segments.map(segment => segment.media_asset_id))];
  const { data: assets, error: assetError } = await admin.from("media_assets")
    .select("id, upload_state, duration_ms").in("id", assetIds);
  if (assetError || !assets) notFound();
  const assetMap = new Map(assets.map(asset => [asset.id, asset]));
  if (segments.some(segment => {
    const asset = assetMap.get(segment.media_asset_id);
    return !asset || asset.upload_state !== "ready" || !Number.isInteger(segment.start_ms) ||
      !Number.isInteger(segment.end_ms) || segment.start_ms < 0 || segment.end_ms <= segment.start_ms ||
      (asset.duration_ms !== null && segment.end_ms > asset.duration_ms);
  })) notFound();

  // Only key presence is needed. Neither the answer nor scoring configuration is read.
  const { data: keys, error: keyError } = await admin.from("answer_keys")
    .select("exercise_item_id").in("exercise_item_id", items.map(item => item.id));
  if (keyError || !keys) notFound();
  const keyedItems = new Set(keys.map(key => key.exercise_item_id));
  if (items.some(item => !keyedItems.has(item.id))) notFound();

  const urls = new Map<string, { url: string; expiresAt: string }>();
  for (const assetId of assetIds) {
    let result: Awaited<ReturnType<typeof createPlaybackUrl>>;
    try {
      result = await createPlaybackUrl(assetId);
    } catch {
      notFound();
    }
    if (!result.ok) notFound();
    urls.set(assetId, { url: result.url, expiresAt: result.expiresAt });
  }

  return {
    exerciseId: exercise.id,
    title: exercise.title,
    instructions: exercise.instructions,
    items: items.map(item => {
      const segment = segmentMap.get(item.media_segment_id!);
      if (!segment) notFound();
      const audio = urls.get(segment.media_asset_id);
      if (!audio) notFound();
      return { id: item.id, position: item.position, prompt: item.prompt, mediaAssetId: segment.media_asset_id,
        startMs: segment.start_ms, endMs: segment.end_ms, audioUrl: audio.url, expiresAt: audio.expiresAt };
    }),
  };
}

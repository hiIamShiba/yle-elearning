import type { StructuredExercisePayload } from "@/features/exercises/contracts/types";
import { buildListeningPaperModel } from "@/features/exercises/listening/presentation";
import { isDigitalListeningEnabled } from "@/features/exercises/listening/rollout";
import {
  assembleStructuredPartsAndItems,
  type ResolvedStructuredMediaLink,
} from "@/features/exercises/structured/assemble";
import type { getSupabaseAdminClient } from "@/lib/supabase/admin";

type AdminClient = ReturnType<typeof getSupabaseAdminClient>;

export type ResolvedDigitalListeningConfig =
  | { enabled: false; error?: string }
  | {
      enabled: true;
      mediaSequence: string;
      initialMediaAssetId: string;
      initialItemId: string | null;
      ownerId: string | null;
    };

/**
 * Central server-side eligibility resolver for digital B1 Listening attempts.
 * Works with the admin client (no Next.js cookies dependency) so every start path
 * — Server Actions and integration tests — enforces the same rollout + structural + audio checks.
 */
export async function resolveDigitalListeningStartConfig(
  admin: AdminClient,
  args: {
    exerciseId: string;
    slug: string;
    title?: string;
    instructions?: string | null;
    difficulty?: string | null;
    settings: Record<string, unknown>;
    ownerId?: string | null;
  },
): Promise<ResolvedDigitalListeningConfig> {
  if (!isDigitalListeningEnabled(args.slug)) {
    return { enabled: false };
  }

  const [partsRes, itemsRes, linksRes] = await Promise.all([
    admin
      .from("exercise_parts")
      .select("id, part_key, position, title, instructions, stimulus, metadata")
      .eq("exercise_id", args.exerciseId)
      .order("position"),
    admin
      .from("exercise_items")
      .select("id, part_id, stable_key, position, item_kind, prompt, content, source_ref")
      .eq("exercise_id", args.exerciseId)
      .order("position"),
    admin
      .from("exercise_media_links")
      .select("part_id, exercise_item_id, media_asset_id, role, slot_key, alt_text")
      .eq("exercise_id", args.exerciseId),
  ]);

  if (partsRes.error || itemsRes.error || linksRes.error) {
    return { enabled: false, error: "Could not verify listening paper configuration." };
  }

  const rawParts = partsRes.data ?? [];
  const rawItems = itemsRes.data ?? [];
  const rawLinks = linksRes.data ?? [];
  const assetIds = [...new Set(rawLinks.map((link) => link.media_asset_id))];

  const readyAssetMap = new Map<string, { id: string; durationMs: number | null }>();
  if (assetIds.length > 0) {
    const { data: assets, error: assetsError } = await admin
      .from("media_assets")
      .select("id, duration_ms, upload_state")
      .in("id", assetIds)
      .eq("upload_state", "ready");
    if (assetsError) {
      return { enabled: false, error: "Could not verify listening audio availability." };
    }
    for (const asset of assets ?? []) {
      readyAssetMap.set(asset.id, { id: asset.id, durationMs: asset.duration_ms });
    }
  }

  const resolvedLinks: ResolvedStructuredMediaLink[] = [];
  for (const link of rawLinks) {
    const ready = readyAssetMap.get(link.media_asset_id);
    if (!ready) continue;
    if (link.role !== "part_audio" && link.role !== "stimulus_image" && link.role !== "option_image") {
      continue;
    }
    resolvedLinks.push({
      partId: link.part_id,
      itemId: link.exercise_item_id,
      asset: {
        mediaAssetId: ready.id,
        role: link.role,
        slotKey: link.slot_key,
        altText: link.alt_text,
        url: `urn:media:${ready.id}`,
        expiresAt: new Date(0).toISOString(),
        durationMs: ready.durationMs,
      },
    });
  }

  const assembled = assembleStructuredPartsAndItems({
    rawParts,
    rawItems,
    resolvedLinks,
  });
  if (!assembled.ok) {
    return {
      enabled: false,
      error: assembled.error.replace(/^Exercise /, "Listening paper "),
    };
  }

  const payload: StructuredExercisePayload = {
    exerciseId: args.exerciseId,
    slug: args.slug,
    title: args.title ?? args.slug,
    exerciseType: "listening_test",
    instructions: args.instructions ?? null,
    difficulty: args.difficulty ?? null,
    settings: args.settings,
    parts: assembled.parts,
    items: assembled.items,
  };

  const built = buildListeningPaperModel(payload);
  if (!built.ok) {
    if (built.reason === "generic") {
      return { enabled: false };
    }
    return {
      enabled: false,
      error: built.message ?? "Required audio recordings for this listening paper are unavailable.",
    };
  }

  return {
    enabled: true,
    mediaSequence: built.model.mediaSequence,
    initialMediaAssetId: built.model.tracks[0].mediaAssetId,
    initialItemId: built.model.itemOrder[0] ?? null,
    ownerId: args.ownerId ?? null,
  };
}

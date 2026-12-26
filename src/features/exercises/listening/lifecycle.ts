import { z } from "zod";
import { itemContentSchema, partStimulusSchema, sourceRefSchema } from "@/features/exercises/contracts/schemas";
import type {
  ResolvedMediaAsset,
  StructuredExerciseItemPayload,
  StructuredExercisePartPayload,
  StructuredExercisePayload,
} from "@/features/exercises/contracts/types";
import { buildListeningPaperModel } from "@/features/exercises/listening/presentation";
import { isDigitalListeningEnabled } from "@/features/exercises/listening/rollout";
import type { ListeningCheckpoint, ListeningPhase } from "@/features/exercises/listening/types";
import type { FinalizedTimedTestResult, SavedTestResponse } from "@/features/exercises/test-runner/types";
import type { getSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";

type AdminClient = ReturnType<typeof getSupabaseAdminClient>;

const checkpointSchema = z.object({
  attemptId: z.string(),
  paperRevision: z.number().int(),
  mediaSequence: z.string(),
  checkpointRevision: z.number().int().min(1),
  phase: z.enum(["waiting_play", "playing", "interrupted", "locked"]),
  trackIndex: z.number().int().min(0).max(3),
  mediaAssetId: z.string(),
  offsetMs: z.number().int().min(0),
  currentItemId: z.string().nullable(),
  bookmarkedItemIds: z.array(z.string()),
  volume: z.number().min(0).max(1),
  activeOwnerId: z.string().nullable(),
  lastAnswerRevision: z.number().int().min(0),
  lockedAt: z.string().nullable(),
  updatedAt: z.string(),
});

const answersSchema = z.array(
  z.object({
    exerciseItemId: z.string(),
    response: z.object({
      optionId: z.string().optional(),
      text: z.string().optional(),
    }),
  }),
);

export function parseListeningCheckpoint(raw: unknown): ListeningCheckpoint | null {
  const parsed = checkpointSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export function mapListeningAnswers(raw: unknown): Record<string, SavedTestResponse> {
  const parsed = answersSchema.safeParse(raw);
  if (!parsed.success) return {};
  const mapped: Record<string, SavedTestResponse> = {};
  for (const entry of parsed.data) {
    mapped[entry.exerciseItemId] = entry.response;
  }
  return mapped;
}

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

  const resolvedLinks: Array<{
    partId: string | null;
    itemId: string | null;
    asset: ResolvedMediaAsset;
  }> = [];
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

  const parts: StructuredExercisePartPayload[] = rawParts.map((part) => {
    const parsedStimulus = partStimulusSchema.safeParse(part.stimulus);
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
      stimulus: parsedStimulus.success ? parsedStimulus.data : { kind: "none" as const },
      metadata,
      audio,
      stimulusImage,
    };
  });

  const items: StructuredExerciseItemPayload[] = [];
  for (const item of rawItems) {
    const parsedContent = itemContentSchema.safeParse(item.content);
    if (!parsedContent.success) {
      return { enabled: false, error: "Listening paper contains invalid item content." };
    }
    if (
      item.item_kind !== "question" &&
      item.item_kind !== "study_card" &&
      item.item_kind !== "theory_block" &&
      item.item_kind !== "self_check"
    ) {
      return { enabled: false, error: "Listening paper contains an invalid item type." };
    }
    const parsedRef = item.source_ref ? sourceRefSchema.safeParse(item.source_ref) : null;
    const optionImages: Record<string, ResolvedMediaAsset> = {};
    for (const link of resolvedLinks) {
      if (link.itemId === item.id && link.asset.role === "option_image") {
        optionImages[link.asset.slotKey] = link.asset;
      }
    }
    items.push({
      id: item.id,
      partId: item.part_id,
      stableKey: item.stable_key,
      position: item.position,
      itemKind: item.item_kind,
      prompt: item.prompt,
      content: parsedContent.data,
      sourceRef: parsedRef?.success ? parsedRef.data : null,
      optionImages,
    });
  }

  const payload: StructuredExercisePayload = {
    exerciseId: args.exerciseId,
    slug: args.slug,
    title: args.title ?? args.slug,
    exerciseType: "listening_test",
    instructions: args.instructions ?? null,
    difficulty: args.difficulty ?? null,
    settings: args.settings,
    parts,
    items,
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

async function readListeningReceipt(
  admin: AdminClient,
  attemptId: string,
  userId: string,
): Promise<FinalizedTimedTestResult | null> {
  const { data, error } = await admin
    .from("exercise_submission_receipts")
    .select("result")
    .eq("submission_id", attemptId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error || !data) return null;
  const { data: attempt } = await admin
    .from("attempts")
    .select("review_unlocked")
    .eq("id", attemptId)
    .maybeSingle();
  if (!attempt?.review_unlocked) return null;
  return data.result as unknown as FinalizedTimedTestResult;
}

export type SaveListeningCheckpointResult =
  | { ok: true; status: "saved"; checkpoint: ListeningCheckpoint }
  | { ok: true; status: "locked"; checkpoint: ListeningCheckpoint; answers: Record<string, SavedTestResponse> }
  | { ok: true; status: "already_finalized" }
  | {
      ok: false;
      reason: "stale_owner" | "stale_revision";
      checkpoint: ListeningCheckpoint;
      answers?: Record<string, SavedTestResponse>;
    }
  | { ok: false; reason: "superseded" | "unavailable" | "error"; error: string };

export async function saveListeningCheckpoint(
  admin: AdminClient,
  args: {
    attemptId: string;
    userId: string;
    ownerId: string;
    claimOwnership: boolean;
    expectedCheckpointRevision: number | null;
    paperRevision: number;
    phase: Exclude<ListeningPhase, "locked">;
    trackIndex: number;
    mediaAssetId: string;
    offsetMs: number;
    currentItemId: string | null;
    bookmarkedItemIds: string[];
    volume: number;
    answerRevision?: number | null;
    answers?: Array<{ exerciseItemId: string; optionId?: string; text?: string }> | null;
  },
  nowOverride?: Date,
): Promise<SaveListeningCheckpointResult> {
  const pAnswers = args.answers
    ? args.answers.map((entry) => ({
        exerciseItemId: entry.exerciseItemId,
        response: {
          ...(entry.optionId !== undefined ? { optionId: entry.optionId } : {}),
          ...(entry.text !== undefined ? { text: entry.text } : {}),
        },
      }))
    : undefined;

  const { data, error } = await admin.rpc("save_listening_checkpoint", {
    p_attempt_id: args.attemptId,
    p_user_id: args.userId,
    p_owner_id: args.ownerId,
    p_claim_ownership: args.claimOwnership,
    p_expected_checkpoint_revision: args.expectedCheckpointRevision ?? (null as unknown as number),
    p_paper_revision: args.paperRevision,
    p_phase: args.phase,
    p_track_index: args.trackIndex,
    p_media_asset_id: args.mediaAssetId,
    p_offset_ms: Math.max(0, Math.round(args.offsetMs)),
    p_current_item_id: args.currentItemId ?? (null as unknown as string),
    p_bookmarked_item_ids: args.bookmarkedItemIds,
    p_volume: Math.max(0, Math.min(1, args.volume)),
    ...(args.answerRevision !== undefined && args.answerRevision !== null
      ? { p_answer_revision: args.answerRevision }
      : {}),
    ...(pAnswers !== undefined ? { p_answers: pAnswers as Json } : {}),
    ...(nowOverride ? { p_now: nowOverride.toISOString() } : {}),
  });

  if (error || !data || typeof data !== "object" || Array.isArray(data)) {
    return { ok: false, reason: "error", error: "Could not save listening progress." };
  }

  const payload = data as Record<string, unknown>;
  if (payload.status === "saved") {
    const checkpoint = parseListeningCheckpoint(payload.checkpoint);
    if (!checkpoint) return { ok: false, reason: "error", error: "Invalid checkpoint response." };
    return { ok: true, status: "saved", checkpoint };
  }
  if (payload.status === "locked") {
    const checkpoint = parseListeningCheckpoint(payload.checkpoint);
    if (!checkpoint) return { ok: false, reason: "error", error: "Invalid locked checkpoint response." };
    return { ok: true, status: "locked", checkpoint, answers: mapListeningAnswers(payload.answers) };
  }
  if (payload.status === "already_finalized") {
    return { ok: true, status: "already_finalized" };
  }
  if (payload.status === "stale_owner" || payload.status === "stale_revision") {
    const checkpoint = parseListeningCheckpoint(payload.checkpoint);
    if (!checkpoint) return { ok: false, reason: "error", error: "Invalid checkpoint state." };
    const answers = payload.answers !== undefined ? mapListeningAnswers(payload.answers) : undefined;
    return {
      ok: false,
      reason: payload.status,
      checkpoint,
      ...(answers !== undefined ? { answers } : {}),
    };
  }
  if (payload.status === "superseded") {
    return { ok: false, reason: "superseded", error: "This exercise was updated after your attempt started." };
  }
  if (payload.status === "attempt_unavailable") {
    return { ok: false, reason: "unavailable", error: "Attempt unavailable." };
  }
  return { ok: false, reason: "error", error: "Could not save listening progress." };
}

export type SaveListeningAnswersResult =
  | { ok: true; status: "saved"; savedAt: string }
  | { ok: true; status: "locked"; lockedAt: string; answers: Record<string, SavedTestResponse> }
  | { ok: true; status: "already_finalized"; result: FinalizedTimedTestResult }
  | {
      ok: false;
      reason: "stale_owner";
      checkpoint: ListeningCheckpoint;
      answers: Record<string, SavedTestResponse>;
    }
  | {
      ok: false;
      reason: "stale_revision";
      checkpoint: ListeningCheckpoint;
      answers: Record<string, SavedTestResponse>;
    }
  | { ok: false; reason: "superseded" | "unavailable" | "error"; error: string };

export async function saveListeningAnswers(
  admin: AdminClient,
  args: {
    attemptId: string;
    userId: string;
    ownerId: string;
    answerRevision: number;
    responses: Array<{ exerciseItemId: string; optionId?: string; text?: string }>;
  },
  nowOverride?: Date,
): Promise<SaveListeningAnswersResult> {
  const payloadAnswers = args.responses.map((entry) => ({
    exerciseItemId: entry.exerciseItemId,
    response: {
      ...(entry.optionId !== undefined ? { optionId: entry.optionId } : {}),
      ...(entry.text !== undefined ? { text: entry.text } : {}),
    },
  }));

  const { data, error } = await admin.rpc("save_timed_attempt_answers", {
    p_attempt_id: args.attemptId,
    p_user_id: args.userId,
    p_answers: payloadAnswers as Json,
    p_owner_id: args.ownerId,
    p_answer_revision: Math.max(0, Math.round(args.answerRevision)),
    ...(nowOverride ? { p_now: nowOverride.toISOString() } : {}),
  });

  if (error || !data || typeof data !== "object" || Array.isArray(data)) {
    return { ok: false, reason: "error", error: "Could not save your answers." };
  }

  const payload = data as Record<string, unknown>;
  if (payload.status === "saved") {
    return { ok: true, status: "saved", savedAt: String(payload.savedAt ?? new Date().toISOString()) };
  }
  if (payload.status === "locked") {
    return {
      ok: true,
      status: "locked",
      lockedAt: String(payload.lockedAt ?? new Date().toISOString()),
      answers: mapListeningAnswers(payload.answers),
    };
  }
  if (payload.status === "already_finalized") {
    const receipt = await readListeningReceipt(admin, args.attemptId, args.userId);
    if (receipt) {
      return { ok: true, status: "already_finalized", result: receipt };
    }
    return { ok: false, reason: "error", error: "Attempt already submitted." };
  }
  if (payload.status === "stale_owner") {
    const checkpoint = parseListeningCheckpoint(payload.checkpoint);
    if (!checkpoint) return { ok: false, reason: "error", error: "Invalid checkpoint state." };
    return {
      ok: false,
      reason: "stale_owner",
      checkpoint,
      answers: mapListeningAnswers(payload.answers),
    };
  }
  if (payload.status === "stale_revision") {
    const checkpoint = parseListeningCheckpoint(payload.checkpoint);
    if (!checkpoint) return { ok: false, reason: "error", error: "Invalid checkpoint state." };
    return {
      ok: false,
      reason: "stale_revision",
      checkpoint,
      answers: mapListeningAnswers(payload.answers),
    };
  }
  if (payload.status === "superseded") {
    return { ok: false, reason: "superseded", error: "This exercise was updated after your attempt started." };
  }
  if (payload.status === "attempt_unavailable") {
    return { ok: false, reason: "unavailable", error: "Attempt unavailable." };
  }
  return { ok: false, reason: "error", error: "Could not save your answers." };
}

export type ClaimListeningOwnershipResult =
  | { ok: true; status: "claimed" | "locked"; checkpoint: ListeningCheckpoint; answers: Record<string, SavedTestResponse> }
  | { ok: true; status: "already_finalized" }
  | { ok: false; reason: "superseded" | "unavailable" | "error"; error: string };

export async function claimListeningOwnership(
  admin: AdminClient,
  args: {
    attemptId: string;
    userId: string;
    ownerId: string;
  },
  nowOverride?: Date,
): Promise<ClaimListeningOwnershipResult> {
  const { data, error } = await admin.rpc("claim_listening_ownership", {
    p_attempt_id: args.attemptId,
    p_user_id: args.userId,
    p_owner_id: args.ownerId,
    ...(nowOverride ? { p_now: nowOverride.toISOString() } : {}),
  });

  if (error || !data || typeof data !== "object" || Array.isArray(data)) {
    return { ok: false, reason: "error", error: "Could not switch playback to this tab. Please try again." };
  }

  const payload = data as Record<string, unknown>;
  if (payload.status === "claimed" || payload.status === "locked") {
    const checkpoint = parseListeningCheckpoint(payload.checkpoint);
    if (!checkpoint) return { ok: false, reason: "error", error: "Invalid checkpoint state." };
    return {
      ok: true,
      status: payload.status,
      checkpoint,
      answers: mapListeningAnswers(payload.answers),
    };
  }
  if (payload.status === "already_finalized") {
    return { ok: true, status: "already_finalized" };
  }
  if (payload.status === "superseded") {
    return { ok: false, reason: "superseded", error: "This exercise was updated after your attempt started." };
  }
  if (payload.status === "attempt_unavailable") {
    return { ok: false, reason: "unavailable", error: "Attempt unavailable." };
  }
  return { ok: false, reason: "error", error: "Could not switch playback to this tab. Please try again." };
}

export type LockListeningAttemptResult =
  | { ok: true; status: "locked" | "already_locked"; checkpoint: ListeningCheckpoint; answers: Record<string, SavedTestResponse> }
  | { ok: true; status: "already_finalized" }
  | {
      ok: false;
      reason: "stale_owner";
      checkpoint: ListeningCheckpoint;
      answers: Record<string, SavedTestResponse>;
    }
  | {
      ok: false;
      reason: "stale_revision";
      checkpoint: ListeningCheckpoint;
      answers: Record<string, SavedTestResponse>;
    }
  | { ok: false; reason: "superseded" | "unavailable" | "error"; error: string };

export async function lockListeningAttempt(
  admin: AdminClient,
  args: {
    attemptId: string;
    userId: string;
    ownerId: string;
    claimOwnership: boolean;
    expectedCheckpointRevision?: number | null;
    mediaAssetId: string;
    offsetMs: number;
    answerRevision: number;
    responses: Array<{ exerciseItemId: string; optionId?: string; text?: string }>;
  },
  nowOverride?: Date,
): Promise<LockListeningAttemptResult> {
  const pAnswers = args.responses.map((entry) => ({
    exerciseItemId: entry.exerciseItemId,
    response: {
      ...(entry.optionId !== undefined ? { optionId: entry.optionId } : {}),
      ...(entry.text !== undefined ? { text: entry.text } : {}),
    },
  }));

  const { data, error } = await admin.rpc("lock_listening_attempt", {
    p_attempt_id: args.attemptId,
    p_user_id: args.userId,
    p_owner_id: args.ownerId,
    p_claim_ownership: args.claimOwnership,
    p_media_asset_id: args.mediaAssetId,
    p_offset_ms: Math.max(0, Math.round(args.offsetMs)),
    p_answer_revision: Math.max(0, Math.round(args.answerRevision)),
    p_answers: pAnswers as Json,
    ...(args.expectedCheckpointRevision !== undefined && args.expectedCheckpointRevision !== null
      ? { p_expected_checkpoint_revision: args.expectedCheckpointRevision }
      : {}),
    ...(nowOverride ? { p_now: nowOverride.toISOString() } : {}),
  });

  if (error || !data || typeof data !== "object" || Array.isArray(data)) {
    return { ok: false, reason: "error", error: "Could not lock your answers. Please retry." };
  }

  const payload = data as Record<string, unknown>;
  if (payload.status === "locked" || payload.status === "already_locked") {
    const checkpoint = parseListeningCheckpoint(payload.checkpoint);
    if (!checkpoint) return { ok: false, reason: "error", error: "Invalid locked checkpoint response." };
    return {
      ok: true,
      status: payload.status,
      checkpoint,
      answers: mapListeningAnswers(payload.answers),
    };
  }
  if (payload.status === "already_finalized") {
    return { ok: true, status: "already_finalized" };
  }
  if (payload.status === "stale_owner") {
    const checkpoint = parseListeningCheckpoint(payload.checkpoint);
    if (!checkpoint) return { ok: false, reason: "error", error: "Invalid checkpoint state." };
    return {
      ok: false,
      reason: "stale_owner",
      checkpoint,
      answers: mapListeningAnswers(payload.answers),
    };
  }
  if (payload.status === "stale_revision") {
    const checkpoint = parseListeningCheckpoint(payload.checkpoint);
    if (!checkpoint) return { ok: false, reason: "error", error: "Invalid checkpoint state." };
    return {
      ok: false,
      reason: "stale_revision",
      checkpoint,
      answers: mapListeningAnswers(payload.answers),
    };
  }
  if (payload.status === "superseded") {
    return { ok: false, reason: "superseded", error: "This exercise was updated after your attempt started." };
  }
  if (payload.status === "attempt_unavailable") {
    return { ok: false, reason: "unavailable", error: "Attempt unavailable." };
  }
  return { ok: false, reason: "error", error: "Could not lock your answers. Please retry." };
}

import type { ListeningCheckpoint, ListeningPhase } from "@/features/exercises/listening/types";
import {
  mapRpcAnswers,
  parseListeningCheckpoint,
  readFinalizedReceipt,
  toRpcAnswerEntries,
} from "@/features/exercises/test-runner/rpc-helpers";
import type { FinalizedTimedTestResult, SavedTestResponse } from "@/features/exercises/test-runner/types";
import type { getSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";

export { parseListeningCheckpoint, mapRpcAnswers as mapListeningAnswers };
export {
  resolveDigitalListeningStartConfig,
  type ResolvedDigitalListeningConfig,
} from "@/features/exercises/listening/start-config";

type AdminClient = ReturnType<typeof getSupabaseAdminClient>;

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
  const pAnswers = args.answers ? toRpcAnswerEntries(args.answers) : undefined;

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
    return { ok: true, status: "locked", checkpoint, answers: mapRpcAnswers(payload.answers) };
  }
  if (payload.status === "already_finalized") {
    return { ok: true, status: "already_finalized" };
  }
  if (payload.status === "stale_owner" || payload.status === "stale_revision") {
    const checkpoint = parseListeningCheckpoint(payload.checkpoint);
    if (!checkpoint) return { ok: false, reason: "error", error: "Invalid checkpoint state." };
    const answers = payload.answers !== undefined ? mapRpcAnswers(payload.answers) : undefined;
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
  const payloadAnswers = toRpcAnswerEntries(args.responses);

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
      answers: mapRpcAnswers(payload.answers),
    };
  }
  if (payload.status === "already_finalized") {
    const receipt = await readFinalizedReceipt(admin, args.attemptId, args.userId);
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
      answers: mapRpcAnswers(payload.answers),
    };
  }
  if (payload.status === "stale_revision") {
    const checkpoint = parseListeningCheckpoint(payload.checkpoint);
    if (!checkpoint) return { ok: false, reason: "error", error: "Invalid checkpoint state." };
    return {
      ok: false,
      reason: "stale_revision",
      checkpoint,
      answers: mapRpcAnswers(payload.answers),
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
      answers: mapRpcAnswers(payload.answers),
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
  const pAnswers = toRpcAnswerEntries(args.responses);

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
      answers: mapRpcAnswers(payload.answers),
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
      answers: mapRpcAnswers(payload.answers),
    };
  }
  if (payload.status === "stale_revision") {
    const checkpoint = parseListeningCheckpoint(payload.checkpoint);
    if (!checkpoint) return { ok: false, reason: "error", error: "Invalid checkpoint state." };
    return {
      ok: false,
      reason: "stale_revision",
      checkpoint,
      answers: mapRpcAnswers(payload.answers),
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

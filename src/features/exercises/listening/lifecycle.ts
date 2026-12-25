import { z } from "zod";
import type { ListeningCheckpoint, ListeningPhase } from "@/features/exercises/listening/types";
import type { SavedTestResponse } from "@/features/exercises/test-runner/types";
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

export type SaveListeningCheckpointResult =
  | { ok: true; status: "saved"; checkpoint: ListeningCheckpoint }
  | { ok: true; status: "locked"; checkpoint: ListeningCheckpoint; answers: Record<string, SavedTestResponse> }
  | { ok: true; status: "already_finalized" }
  | { ok: false; reason: "stale_owner" | "stale_revision"; checkpoint: ListeningCheckpoint }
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
    return { ok: false, reason: payload.status, checkpoint };
  }
  if (payload.status === "superseded") {
    return { ok: false, reason: "superseded", error: "This exercise was updated after your attempt started." };
  }
  if (payload.status === "attempt_unavailable") {
    return { ok: false, reason: "unavailable", error: "Attempt unavailable." };
  }
  return { ok: false, reason: "error", error: "Could not save listening progress." };
}

export type LockListeningAttemptResult =
  | { ok: true; status: "locked" | "already_locked"; checkpoint: ListeningCheckpoint; answers: Record<string, SavedTestResponse> }
  | { ok: true; status: "already_finalized" }
  | { ok: false; reason: "stale_owner"; checkpoint: ListeningCheckpoint }
  | { ok: false; reason: "superseded" | "unavailable" | "error"; error: string };

export async function lockListeningAttempt(
  admin: AdminClient,
  args: {
    attemptId: string;
    userId: string;
    ownerId: string;
    claimOwnership: boolean;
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
    return { ok: false, reason: "stale_owner", checkpoint };
  }
  if (payload.status === "superseded") {
    return { ok: false, reason: "superseded", error: "This exercise was updated after your attempt started." };
  }
  if (payload.status === "attempt_unavailable") {
    return { ok: false, reason: "unavailable", error: "Attempt unavailable." };
  }
  return { ok: false, reason: "error", error: "Could not lock your answers. Please retry." };
}

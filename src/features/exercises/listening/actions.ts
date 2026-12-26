"use server";

import { z } from "zod";
import {
  claimListeningOwnership,
  lockListeningAttempt,
  saveListeningAnswers,
  saveListeningCheckpoint,
  type ClaimListeningOwnershipResult,
  type LockListeningAttemptResult,
  type SaveListeningAnswersResult,
  type SaveListeningCheckpointResult,
} from "@/features/exercises/listening/lifecycle";
import { startTimedAttempt } from "@/features/exercises/test-runner/lifecycle";
import type { StartTimedTestResult } from "@/features/exercises/test-runner/types";
import { requireAuth } from "@/lib/auth/require-auth";
import { createPlaybackUrl } from "@/lib/media/actions";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

const responseEntrySchema = z.object({
  exerciseItemId: z.uuid(),
  optionId: z.string().max(120).optional(),
  text: z.string().max(5000).optional(),
});

const prepareSchema = z.object({
  exerciseId: z.uuid(),
  expectedRevision: z.number().int().positive(),
  assignmentId: z.uuid().nullable().optional(),
  ownerId: z.string().trim().min(1).max(120),
});

const saveCheckpointSchema = z.object({
  attemptId: z.uuid(),
  ownerId: z.string().trim().min(1).max(120),
  claimOwnership: z.boolean().default(false),
  expectedCheckpointRevision: z.number().int().positive().nullable().default(null),
  paperRevision: z.number().int().positive(),
  phase: z.enum(["waiting_play", "playing", "interrupted"]),
  trackIndex: z.number().int().min(0).max(3),
  mediaAssetId: z.uuid(),
  offsetMs: z.number().int().min(0).max(7_200_000),
  currentItemId: z.uuid().nullable(),
  bookmarkedItemIds: z.array(z.uuid()).max(25),
  volume: z.number().min(0).max(1),
  answerRevision: z.number().int().min(0).nullable().optional(),
  answers: z.array(responseEntrySchema).max(25).nullable().optional(),
});

const saveAnswersSchema = z.object({
  attemptId: z.uuid(),
  ownerId: z.string().trim().min(1).max(120),
  answerRevision: z.number().int().min(0),
  responses: z.array(responseEntrySchema).max(25),
});

const takeOverSchema = z.object({
  attemptId: z.uuid(),
  ownerId: z.string().trim().min(1).max(120),
});

const lockSchema = z.object({
  attemptId: z.uuid(),
  ownerId: z.string().trim().min(1).max(120),
  claimOwnership: z.boolean().default(false),
  expectedCheckpointRevision: z.number().int().positive().nullable().optional(),
  mediaAssetId: z.uuid(),
  offsetMs: z.number().int().min(0).max(7_200_000),
  answerRevision: z.number().int().min(0),
  responses: z.array(responseEntrySchema).max(25),
});

export async function prepareDigitalListeningAttemptAction(
  input: unknown,
): Promise<StartTimedTestResult> {
  const user = await requireAuth();
  const parsed = prepareSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Invalid listening session request." };
  }

  const admin = getSupabaseAdminClient();
  return startTimedAttempt(admin, {
    userId: user.id,
    exerciseId: parsed.data.exerciseId,
    expectedRevision: parsed.data.expectedRevision,
    assignmentId: parsed.data.assignmentId ?? null,
    durationMinutes: null,
    ownerId: parsed.data.ownerId,
  });
}

export async function saveListeningCheckpointAction(
  input: unknown,
): Promise<SaveListeningCheckpointResult> {
  const user = await requireAuth();
  const parsed = saveCheckpointSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, reason: "error", error: "Invalid checkpoint payload." };
  }

  if (parsed.data.answers) {
    const seen = new Set<string>();
    for (const entry of parsed.data.answers) {
      if (seen.has(entry.exerciseItemId)) {
        return { ok: false, reason: "error", error: "Duplicate item in checkpoint payload." };
      }
      seen.add(entry.exerciseItemId);
    }
  }

  const admin = getSupabaseAdminClient();
  return saveListeningCheckpoint(admin, {
    ...parsed.data,
    userId: user.id,
  });
}

export async function saveListeningAnswersAction(
  input: unknown,
): Promise<SaveListeningAnswersResult> {
  const user = await requireAuth();
  const parsed = saveAnswersSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, reason: "error", error: "Invalid answer payload." };
  }

  const seen = new Set<string>();
  for (const entry of parsed.data.responses) {
    if (seen.has(entry.exerciseItemId)) {
      return { ok: false, reason: "error", error: "Duplicate item in answer payload." };
    }
    seen.add(entry.exerciseItemId);
  }

  const admin = getSupabaseAdminClient();
  return saveListeningAnswers(admin, {
    ...parsed.data,
    userId: user.id,
  });
}

export async function takeOverListeningAttemptAction(
  input: unknown,
): Promise<ClaimListeningOwnershipResult> {
  const user = await requireAuth();
  const parsed = takeOverSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, reason: "error", error: "Invalid takeover request." };
  }

  const admin = getSupabaseAdminClient();
  return claimListeningOwnership(admin, {
    ...parsed.data,
    userId: user.id,
  });
}

export async function lockListeningAttemptAction(
  input: unknown,
): Promise<LockListeningAttemptResult> {
  const user = await requireAuth();
  const parsed = lockSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, reason: "error", error: "Invalid lock payload." };
  }

  const seen = new Set<string>();
  for (const entry of parsed.data.responses) {
    if (seen.has(entry.exerciseItemId)) {
      return { ok: false, reason: "error", error: "Duplicate item in lock payload." };
    }
    seen.add(entry.exerciseItemId);
  }

  const admin = getSupabaseAdminClient();
  return lockListeningAttempt(admin, {
    ...parsed.data,
    userId: user.id,
  });
}

export async function renewListeningMediaUrlAction(
  mediaAssetId: string,
): Promise<{ ok: true; url: string; expiresAt: string } | { ok: false; error: string }> {
  const res = await createPlaybackUrl(mediaAssetId);
  if (!res.ok) return res;
  return { ok: true, url: res.url, expiresAt: res.expiresAt };
}

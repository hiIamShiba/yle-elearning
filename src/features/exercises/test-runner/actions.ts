"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { resolveReadingRollout } from "@/features/exercises/reading/rollout";
import { loadStructuredExercise } from "@/features/exercises/structured/loader";
import {
  finalizeTimedAttempt,
  saveTimedAttemptAnswers,
  startTimedAttempt,
} from "@/features/exercises/test-runner/lifecycle";
import type {
  FinalizeTimedTestResult,
  SaveTimedAnswersResult,
  StartTimedTestResult,
} from "@/features/exercises/test-runner/types";
import { requireAuth } from "@/lib/auth/require-auth";
import { createPlaybackUrl } from "@/lib/media/actions";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

const startSchema = z.object({
  expectedRevision: z.number().int().positive(),
  exerciseId: z.uuid(),
  assignmentId: z.uuid().nullable().optional(),
  durationMinutes: z.number().int().min(1).max(180).nullable(),
});

const responseEntrySchema = z.object({
  exerciseItemId: z.uuid(),
  expected: z.object({
    optionId: z.string().max(120).optional(),
    text: z.string().max(5000).optional(),
  }).optional(),
  optionId: z.string().max(120).optional(),
  text: z.string().max(5000).optional(),
});

const saveSchema = z.object({
  attemptId: z.uuid(),
  responses: z.array(responseEntrySchema).max(500),
});

const finalizeSchema = z.object({
  attemptId: z.uuid(),
  reason: z.enum(["manual", "expired"]).default("manual"),
  responses: z.array(responseEntrySchema).max(500).optional(),
  reviewedAnswers: z.array(responseEntrySchema).max(500).optional(),
});

export async function startTimedTestAction(input: unknown): Promise<StartTimedTestResult> {
  const user = await requireAuth();
  const parsed = startSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Enter a whole number of minutes within the allowed limit." };
  }

  const admin = getSupabaseAdminClient();
  const result = await startTimedAttempt(admin, {
    expectedRevision: parsed.data.expectedRevision,
    userId: user.id,
    exerciseId: parsed.data.exerciseId,
    assignmentId: parsed.data.assignmentId ?? null,
    durationMinutes: parsed.data.durationMinutes,
    legacyOnly: true,
    async resolveReadingMode(exerciseId) {
      const paper = await loadStructuredExercise(exerciseId);
      return resolveReadingRollout(paper).startMode;
    },
  });
  return result;
}

export async function saveTimedTestAnswersAction(input: unknown): Promise<SaveTimedAnswersResult> {
  const user = await requireAuth();
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Invalid answer payload." };
  }

  const seen = new Set<string>();
  for (const entry of parsed.data.responses) {
    if (seen.has(entry.exerciseItemId)) {
      return { ok: false, error: "Duplicate item in save payload." };
    }
    seen.add(entry.exerciseItemId);
  }

  const admin = getSupabaseAdminClient();
  return saveTimedAttemptAnswers(admin, {
    attemptId: parsed.data.attemptId,
    userId: user.id,
    responses: parsed.data.responses,
  });
}

export async function finalizeTimedTestAction(input: unknown): Promise<FinalizeTimedTestResult> {
  const user = await requireAuth();
  const parsed = finalizeSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Invalid submission request." };
  }

  const seen = new Set<string>();
  for (const entry of parsed.data.responses ?? []) {
    if (seen.has(entry.exerciseItemId)) {
      return { ok: false, error: "Duplicate item in submission." };
    }
    seen.add(entry.exerciseItemId);
  }

  const admin = getSupabaseAdminClient();
  const result = await finalizeTimedAttempt(admin, {
    attemptId: parsed.data.attemptId,
    userId: user.id,
    responses: parsed.data.responses,
    reason: parsed.data.reason,
    reviewedAnswers: parsed.data.reviewedAnswers,
  });

  if (result.ok) {
    revalidatePath("/dashboard");
    revalidatePath("/history");
  }
  return result;
}

export async function renewPartMediaUrlAction(
  mediaAssetId: string,
): Promise<{ ok: true; url: string; expiresAt: string } | { ok: false; error: string }> {
  const res = await createPlaybackUrl(mediaAssetId);
  if (!res.ok) return res;
  return { ok: true, url: res.url, expiresAt: res.expiresAt };
}

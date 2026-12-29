import { z } from "zod";
import type {
  FinalizedTimedTestResult,
  ListeningCheckpoint,
  SavedTestResponse,
} from "@/features/exercises/test-runner/types";
import type { getSupabaseAdminClient } from "@/lib/supabase/admin";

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

const rpcAnswersSchema = z.array(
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

export function mapRpcAnswers(raw: unknown): Record<string, SavedTestResponse> {
  const parsed = rpcAnswersSchema.safeParse(raw);
  if (!parsed.success) return {};
  const mapped: Record<string, SavedTestResponse> = {};
  for (const entry of parsed.data) {
    mapped[entry.exerciseItemId] = entry.response;
  }
  return mapped;
}

export function toRpcAnswerEntries(
  responses: ReadonlyArray<{ exerciseItemId: string; expected?: SavedTestResponse; optionId?: string; text?: string }>,
) {
  return responses.map((entry) => ({
    exerciseItemId: entry.exerciseItemId,
    ...(entry.expected ? { expected: entry.expected } : {}),
    response: {
      ...(entry.optionId !== undefined ? { optionId: entry.optionId } : {}),
      ...(entry.text !== undefined ? { text: entry.text } : {}),
    },
  }));
}

export async function readFinalizedReceipt(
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

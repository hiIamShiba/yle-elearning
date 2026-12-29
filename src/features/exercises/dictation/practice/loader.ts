import "server-only";

import { z } from "zod";

import {
  PracticeRequestError,
  MAX_PRACTICE_ITEMS,
  readPracticeState,
  resultSchema,
  toPracticeItem,
  toPracticeResult,
} from "@/features/exercises/dictation/practice/records";
import type { PracticeResult, PracticeWorkspace } from "@/features/exercises/dictation/practice/types";
import { dictationReviewItemColumns, loadDictationReviewContexts } from "@/features/learning/review-context-loader";
import { getUser } from "@/lib/auth/get-user";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export async function getPracticeAvailability(exerciseIds: string[]): Promise<Set<string>> {
  if (!exerciseIds.length) return new Set<string>();
  const user = await getUser();
  if (!user) return new Set<string>();

  const { data, error } = await getSupabaseAdminClient().rpc("dictation_practice_available_ids", {
    p_user_id: user.id, p_exercise_ids: [...new Set(exerciseIds)],
  });
  if (error || !data) throw new Error("Could not check dictation practice availability.");
  return new Set(data);
}

export async function getUnfinishedPractice(exercises: { id: string; content_revision: number }[]) {
  const unfinished = new Set<string>();
  if (!exercises.length) return unfinished;
  const user = await getUser();
  if (!user) return unfinished;
  const revisions = new Map(exercises.map(exercise => [exercise.id, exercise.content_revision]));
  const db = await getSupabaseServerClient();
  // Missed-sentence reviews resume from their own result, separately from regular practice.
  const { data, error } = await db.from("dictation_practice_sessions")
    .select("exercise_id, content_revision")
    .eq("user_id", user.id).in("exercise_id", [...revisions.keys()])
    .is("finished_at", null).is("review_result_id", null);
  if (error) throw new Error("Could not load your saved dictations.");
  for (const session of data) {
    if (revisions.get(session.exercise_id) === session.content_revision) unfinished.add(session.exercise_id);
  }
  return unfinished;
}

export async function loadPracticeResult(attemptId: string): Promise<PracticeResult | null> {
  if (!z.uuid().safeParse(attemptId).success) return null;
  const user = await getUser();
  if (!user) return null;
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.from("dictation_practice_results")
    .select("id, exercise_id, session_id, finished_at, transcript_opened_at, summary")
    .eq("id", attemptId).eq("user_id", user.id).maybeSingle();
  if (error || !data) return null;
  const result = resultSchema.safeParse(data);
  return result.success ? toPracticeResult(result.data) : null;
}

export async function startPracticeWorkspace(userId: string, input: {
  exerciseId: string;
  startWithoutPreview?: boolean;
  reviewAttemptId?: string;
}): Promise<PracticeWorkspace> {
  const admin = getSupabaseAdminClient();
  const { data, error } = await admin.rpc("start_dictation_practice", {
    p_user_id: userId,
    p_exercise_id: input.exerciseId,
    p_tab: input.startWithoutPreview || input.reviewAttemptId ? "dictation" : "transcript",
    ...(input.reviewAttemptId && { p_review_result_id: input.reviewAttemptId }),
  });
  const { session, items } = readPracticeState(data, error);

  // The start RPC authenticates access and binds the revision before metadata can leave the server.
  const [exerciseQuery, itemQuery] = await Promise.all([
    admin.from("exercises").select("id, title, instructions, courses(slug), skills(code)").eq("id", session.exercise_id)
      .eq("content_revision", session.content_revision).eq("is_published", true).maybeSingle(),
    admin.from("exercise_items").select(dictationReviewItemColumns)
      .eq("exercise_id", session.exercise_id).order("position").limit(MAX_PRACTICE_ITEMS + 1),
  ]);
  const exercise = exerciseQuery.data;
  if (!exercise || !itemQuery.data?.length || itemQuery.data.length > MAX_PRACTICE_ITEMS || !items.length) {
    throw new PracticeRequestError("This exercise is unavailable for practice.");
  }
  const contexts = await loadDictationReviewContexts(admin, itemQuery.data);
  const transcriptItems = itemQuery.data.map((row) => {
    const segment = contexts.get(row.id)?.segment;
    if (!segment || segment.startMs < 0 || segment.endMs <= segment.startMs) {
      throw new PracticeRequestError("This exercise is missing a recording segment.");
    }
    return {
      id: row.id,
      position: row.position,
      prompt: row.prompt,
      mediaAssetId: segment.assetId,
      startMs: segment.startMs,
      endMs: segment.endMs,
      // Playback requests the first signed URL through the shared renewal path.
      audioUrl: "",
      expiresAt: "",
    };
  });
  const audioByItem = new Map(transcriptItems.map((item) => [item.id, item]));

  return {
    exerciseId: exercise.id,
    exitHref: session.review_result_id
      ? `/history/${session.review_result_id}`
      : exercise.courses && exercise.skills
        ? `/learn/courses/${encodeURIComponent(exercise.courses.slug)}/${encodeURIComponent(exercise.skills.code)}#exercise-${exercise.id}`
        : "/learn",
    title: exercise.title,
    instructions: exercise.instructions,
    sessionId: session.id,
    activeTab: session.active_tab,
    activeItemId: session.active_item_id,
    transcriptOpenedAt: session.transcript_opened_at,
    revision: session.revision,
    reviewAttemptId: session.review_result_id,
    transcriptItems,
    items: items.map((row) => {
      const audio = audioByItem.get(row.exercise_item_id);
      if (!audio) throw new PracticeRequestError("This exercise is unavailable for practice.");
      return { ...audio, ...toPracticeItem(row), position: row.position };
    }),
  };
}

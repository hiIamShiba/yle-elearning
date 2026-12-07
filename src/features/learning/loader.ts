import "server-only";

import { cache } from "react";
import { requireAuth } from "@/lib/auth/require-auth";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { getSupabaseServerClient } from "@/lib/supabase/server";

/** Page through PostgREST's row limit so long histories do not silently lose progress. */
async function allRows<T>(fetch: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += 1000) {
    const result = await fetch(from, from + 999);
    if (result.error || !result.data) throw new Error("Your learning data could not be loaded. Please try again.");
    rows.push(...result.data);
    if (result.data.length < 1000) return rows;
  }
}

/**
 * Request-scoped learner catalog and progress loader.
 * Course/skill/exercise queries run under the cookie-scoped client so RLS enforces
 * active enrollment and publication. Minimal exercise titles for the student's own
 * past attempts remain readable even if an enrollment is later revoked.
 */
export const loadLearning = cache(async () => {
  const user = await requireAuth();
  const db = await getSupabaseServerClient();
  const [courses, skills, courseSkills, exercises, attempts, studyCompletions, exerciseCompletions] = await Promise.all([
    allRows((from, to) =>
      db.from("courses").select("id, slug, name, level, description").eq("is_published", true).order("name").order("id").range(from, to),
    ),
    allRows((from, to) => db.from("skills").select("id, code, name").order("name").order("id").range(from, to)),
    allRows((from, to) => db.from("course_skills").select("course_id, skill_id").order("course_id").order("skill_id").range(from, to)),
    allRows((from, to) =>
      db
        .from("exercises")
        .select("id, title, slug, course_id, skill_id, exercise_type, difficulty, instructions, settings, content_revision")
        .eq("is_published", true)
        .order("title")
        .order("id")
        .range(from, to),
    ),
    allRows((from, to) =>
      db
        .from("attempts")
        .select(
          "id, assignment_id, exercise_id, course_id, started_at, submitted_at, score, max_score, is_completed, review_unlocked, exercise_version, metadata",
        )
        .eq("user_id", user.id)
        .order("started_at", { ascending: false })
        .order("id")
        .range(from, to),
    ),
    allRows((from, to) =>
      db
        .from("study_completions")
        .select("id, exercise_id, mode, completed_at, updated_at")
        .eq("user_id", user.id)
        .order("completed_at", { ascending: false })
        .order("id")
        .range(from, to),
    ),
    allRows((from, to) =>
      db
        .from("exercise_completions")
        .select("id, exercise_id, course_id, exercise_version, first_attempt_id, latest_attempt_id, completed_at")
        .eq("user_id", user.id)
        .order("completed_at", { ascending: false })
        .order("id")
        .range(from, to),
    ),
  ]);

  const visibleExerciseIds = new Set(exercises.map((exercise) => exercise.id));
  const historicalIds = [
    ...new Set(attempts.map((attempt) => attempt.exercise_id).filter((id) => !visibleExerciseIds.has(id))),
  ];

  let historicalExerciseMeta: Array<{ id: string; title: string; exercise_type: string }> = [];
  if (historicalIds.length > 0) {
    const admin = getSupabaseAdminClient();
    const { data } = await admin
      .from("exercises")
      .select("id, title, exercise_type")
      .in("id", historicalIds);
    historicalExerciseMeta = data ?? [];
  }

  return {
    courses,
    skills,
    courseSkills,
    exercises,
    attempts,
    studyCompletions,
    exerciseCompletions,
    historicalExerciseMeta,
  };
});

export type LearningData = Awaited<ReturnType<typeof loadLearning>>;

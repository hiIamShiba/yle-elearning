import { notFound } from "next/navigation";
import { cache } from "react";
import { canStaffManageCourse, getAuthorizedCourseIds } from "@/lib/auth/course-access";
import { requireRole } from "@/lib/auth/require-role";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

export async function contentCatalog() {
  const profile = await requireRole("teacher", "admin");
  const db = getSupabaseAdminClient();
  const assignedCourseIds = profile.role === "teacher" ? await getAuthorizedCourseIds(profile, db) : [];

  if (profile.role === "teacher" && !assignedCourseIds.length) {
    const skills = await db.from("skills").select("id, code, name").order("name");
    if (skills.error) throw new Error("Content could not be loaded. Please try again.");
    return { profile, courses: [], skills: skills.data ?? [], links: [], exercises: [] };
  }

  const coursesQuery =
    profile.role === "admin"
      ? db.from("courses").select("id, slug, name, level, description, is_published").order("name")
      : db
          .from("courses")
          .select("id, slug, name, level, description, is_published")
          .in("id", assignedCourseIds)
          .order("name");

  const linksQuery =
    profile.role === "admin"
      ? db.from("course_skills").select("course_id, skill_id")
      : db.from("course_skills").select("course_id, skill_id").in("course_id", assignedCourseIds);

  const exercisesQuery =
    profile.role === "admin"
      ? db
          .from("exercises")
          .select("id, title, slug, course_id, skill_id, exercise_type, is_published, created_by")
          .order("created_at", { ascending: false })
      : db
          .from("exercises")
          .select("id, title, slug, course_id, skill_id, exercise_type, is_published, created_by")
          .in("course_id", assignedCourseIds)
          .order("created_at", { ascending: false });

  const [courses, skills, links, exercises] = await Promise.all([
    coursesQuery,
    db.from("skills").select("id, code, name").order("name"),
    linksQuery,
    exercisesQuery,
  ]);

  for (const result of [courses, skills, links, exercises]) {
    if (result.error) throw new Error("Content could not be loaded. Please try again.");
  }

  return {
    profile,
    courses: courses.data ?? [],
    skills: skills.data ?? [],
    links: links.data ?? [],
    exercises: exercises.data ?? [],
  };
}

export const managedExercise = cache(async (exerciseId: string) => {
  const profile = await requireRole("teacher", "admin");
  const db = getSupabaseAdminClient();
  const { data: exercise, error } = await db
    .from("exercises")
    .select(
      "id, title, slug, course_id, skill_id, exercise_type, instructions, difficulty, source_provider, source_url, permission_status, content_version, attribution, content_revision, is_published, created_by, courses(name), skills(name)",
    )
    .eq("id", exerciseId)
    .maybeSingle();

  if (error) throw new Error("Exercise could not be loaded.");
  if (!exercise || !(await canStaffManageCourse(profile, exercise.course_id, db))) notFound();
  return { profile, db, exercise };
});

export async function structuredExerciseSummary(exerciseId: string) {
  const { db, exercise } = await managedExercise(exerciseId);
  const [parts, items, links] = await Promise.all([
    db.from("exercise_parts").select("id, part_key, position, title").eq("exercise_id", exerciseId).order("position"),
    db.from("exercise_items").select("id, part_id, position, item_kind, stable_key").eq("exercise_id", exerciseId).order("position"),
    db.from("exercise_media_links").select("id, role, media_asset_id").eq("exercise_id", exerciseId),
  ]);
  if (parts.error || items.error || links.error) throw new Error("Structured exercise summary could not be loaded.");
  const itemIds = (items.data ?? []).map((item) => item.id);
  const keys = itemIds.length
    ? await db.from("answer_keys").select("exercise_item_id").in("exercise_item_id", itemIds)
    : { data: [], error: null };
  if (keys.error) throw new Error("Answer key summary could not be loaded.");
  return {
    exercise,
    parts: parts.data ?? [],
    items: items.data ?? [],
    mediaLinks: links.data ?? [],
    keyedCount: keys.data?.length ?? 0,
  };
}

export async function exerciseEditor(exerciseId: string) {
  const context = await managedExercise(exerciseId);
  const { data: items, error } = await context.db
    .from("exercise_items")
    .select("id, position, prompt, media_segment_id")
    .eq("exercise_id", exerciseId)
    .order("position");
  if (error) throw new Error("Items could not be loaded.");
  const ids = (items ?? []).map((item) => item.id);
  const { data: keys, error: keyError } = ids.length
    ? await context.db.from("answer_keys").select("exercise_item_id, answer, scoring_config").in("exercise_item_id", ids)
    : { data: [], error: null };
  if (keyError) throw new Error("Transcripts could not be loaded.");
  return {
    ...context,
    items: (items ?? []).map((item) => {
      const answer = keys?.find((key) => key.exercise_item_id === item.id)?.answer;
      const transcript =
        answer && typeof answer === "object" && !Array.isArray(answer) && typeof answer.transcript === "string"
          ? answer.transcript
          : "";
      return {
        ...item,
        transcript,
        scoringConfig: keys?.find((key) => key.exercise_item_id === item.id)?.scoring_config ?? null,
      };
    }),
  };
}

/** Teacher preview only. Reuse playback authorization and short-lived URLs rather than exposing object keys. */
export async function exerciseAudioPreview(exerciseId: string) {
  const { db } = await managedExercise(exerciseId);
  const rows = await db.from("exercise_items").select("id, media_segment_id").eq("exercise_id", exerciseId);
  if (rows.error) throw new Error("Audio preview could not be loaded.");
  const ids = (rows.data ?? []).flatMap((item) => (item.media_segment_id ? [item.media_segment_id] : []));
  if (!ids.length) return [];
  const segments = await db.from("media_segments").select("id, media_asset_id, start_ms, end_ms").in("id", ids);
  if (segments.error) throw new Error("Audio preview could not be loaded.");
  const { createPlaybackUrl } = await import("@/lib/media/actions");
  const assetIds = [...new Set((segments.data ?? []).map((segment) => segment.media_asset_id))];
  const urls = new Map(
    await Promise.all(
      assetIds.map(async (id) => {
        try {
          const result = await createPlaybackUrl(id);
          return [id, result.ok ? result.url : null] as const;
        } catch {
          return [id, null] as const;
        }
      }),
    ),
  );
  return (rows.data ?? []).map((item) => {
    const segment = segments.data?.find((row) => row.id === item.media_segment_id);
    const url = segment ? urls.get(segment.media_asset_id) : null;
    return { itemId: item.id, url: url && segment ? `${url}#t=${segment.start_ms / 1000},${segment.end_ms / 1000}` : null };
  });
}

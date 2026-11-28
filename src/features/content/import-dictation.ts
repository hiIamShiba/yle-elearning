import type { SupabaseClient } from "@supabase/supabase-js";
import { canStaffManageCourse } from "@/lib/auth/course-access";
import type { Database } from "@/lib/supabase/database.types";
import { importSchema } from "@/features/content/schemas";

/** Shared with the Node operator entrypoint. Create-only imports never overwrite an existing lesson. */
export async function validateDictationImport(
  db: SupabaseClient<Database>,
  raw: unknown,
  actor?: { id: string; role: string },
) {
  if (actor && !["teacher", "admin"].includes(actor.role)) {
    throw new Error("Only teachers and administrators can import content.");
  }
  const input = importSchema.parse(raw);
  const [course, skill, asset] = await Promise.all([
    db.from("courses").select("id, slug").eq("slug", input.courseSlug).maybeSingle(),
    db.from("skills").select("id").eq("code", input.skillCode).maybeSingle(),
    db
      .from("media_assets")
      .select("id, object_key, upload_state, duration_ms, created_by")
      .eq("object_key", input.audio.objectKey)
      .maybeSingle(),
  ]);
  if (course.error || skill.error || asset.error) {
    throw new Error("Could not resolve the import references.");
  }
  if (!course.data || !skill.data) {
    throw new Error("The course and skill must exist before importing.");
  }
  if (actor && !(await canStaffManageCourse(actor, course.data.id, db))) {
    throw new Error("You are not assigned to this destination course.");
  }
  const link = await db
    .from("course_skills")
    .select("course_id")
    .eq("course_id", course.data.id)
    .eq("skill_id", skill.data.id)
    .maybeSingle();
  if (link.error || !link.data) {
    throw new Error("Assign this skill to the course before importing.");
  }

  const coursePrefix = `courses/${course.data.slug}/`;
  const assetMatchesCourse = Boolean(asset.data?.object_key?.startsWith(coursePrefix));
  if (
    !asset.data ||
    asset.data.upload_state !== "ready" ||
    (actor && actor.role !== "admin" && asset.data.created_by !== actor.id && !assetMatchesCourse)
  ) {
    throw new Error(
      "Upload and finalize your recording before importing. The object key must match a ready recording for this course.",
    );
  }
  const duration = asset.data.duration_ms;
  if (duration !== null && input.items.some((item) => item.endMs > duration)) {
    throw new Error("An audio segment exceeds the recording duration.");
  }
  return { input, courseId: course.data.id, skillId: skill.data.id, assetId: asset.data.id };
}

export async function importDictation(
  db: SupabaseClient<Database>,
  raw: unknown,
  actor: { id: string; role: string },
) {
  const { input, courseId, skillId, assetId } = await validateDictationImport(db, raw, actor);
  const exercise = await db
    .from("exercises")
    .insert({
      course_id: courseId,
      skill_id: skillId,
      slug: input.slug,
      title: input.title,
      exercise_type: "dictation",
      instructions: input.instructions,
      source_provider: input.source.provider,
      source_url: input.source.sourceUrl,
      permission_status: input.source.permissionStatus,
      created_by: actor.id,
      is_published: false,
    })
    .select("id")
    .single();
  if (exercise.error || !exercise.data) {
    throw new Error(
      exercise.error?.code === "23505"
        ? "This exercise already exists. Import never replaces existing content; edit it in the library."
        : "Could not create the imported draft.",
    );
  }
  const exerciseId = exercise.data.id;
  const segments = input.items.map((item) => ({
    id: crypto.randomUUID(),
    media_asset_id: assetId,
    position: item.position,
    start_ms: item.startMs,
    end_ms: item.endMs,
  }));
  const savedSegments = await db.from("media_segments").insert(segments);
  if (savedSegments.error) {
    throw new Error("Draft created, but segments failed. Open the exercise library to complete it.");
  }
  const items = input.items.map((item, i) => ({
    id: crypto.randomUUID(),
    exercise_id: exerciseId,
    position: item.position,
    content: {},
    media_segment_id: segments[i].id,
  }));
  const savedItems = await db.from("exercise_items").insert(items);
  if (savedItems.error) {
    throw new Error("Draft created, but items failed. Open the exercise library to complete it.");
  }
  const keys = await db.from("answer_keys").insert(
    input.items.map((item, i) => ({
      exercise_item_id: items[i].id,
      answer: { transcript: item.transcript },
      scoring_config: item.scoring,
    })),
  );
  if (keys.error) {
    throw new Error("Draft created, but transcripts failed. Open the exercise library to complete it.");
  }
  return exerciseId;
}

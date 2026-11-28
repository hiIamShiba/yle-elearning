import type { PostgrestResponse, PostgrestSingleResponse } from "@supabase/supabase-js";

import { canStaffManageCourse, getAuthorizedCourseIds } from "@/lib/auth/course-access";
import { MediaValidationError } from "@/lib/media/errors";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export type UploadTarget = {
  courseId: string;
  skillId: string;
  exerciseId: string;
};

export type MediaActor = { id: string; role: string };

async function assertCourseStaff(actor: MediaActor, courseId: string | null | undefined) {
  const admin = await getSupabaseAdminClient();
  if (!(await canStaffManageCourse(actor, courseId, admin))) {
    throw new MediaValidationError("This content is not available for your account.");
  }
}

async function assertAssetUsableByActor(
  actor: MediaActor,
  asset: { created_by: string | null; object_key?: string | null },
  targetCourseSlug?: string,
) {
  if (actor.role === "admin") return;
  if (actor.role !== "teacher") {
    throw new MediaValidationError("This content is not available for your account.");
  }
  if (asset.created_by === actor.id) return;
  if (targetCourseSlug && asset.object_key?.startsWith(`courses/${targetCourseSlug}/`)) return;

  const admin = await getSupabaseAdminClient();
  const assignedIds = await getAuthorizedCourseIds(actor, admin);
  if (assignedIds.length > 0 && asset.object_key) {
    const { data: courses } = await admin.from("courses").select("slug").in("id", assignedIds);
    if ((courses ?? []).some((course) => asset.object_key!.startsWith(`courses/${course.slug}/`))) {
      return;
    }
  }
  throw new MediaValidationError("This content is not available for your account.");
}

export type StaffAsset = {
  objectKey: string;
  mimeType: string | null;
  uploadState: string;
};

function oneOrThrow<T>(result: PostgrestSingleResponse<T>): T | null {
  if (result.error) throw result.error;
  return result.data;
}

export async function resolveUploadTarget(
  input: {
    courseSlug: string;
    skillCode: string;
    exerciseSlug: string;
    exerciseType: string;
  },
  actor: MediaActor,
): Promise<UploadTarget> {
  const admin = await getSupabaseAdminClient();

  const course = oneOrThrow(
    await admin.from("courses").select("id").eq("slug", input.courseSlug).maybeSingle(),
  );
  if (!course) {
    throw new MediaValidationError("The course slug does not match any course.");
  }

  await assertCourseStaff(actor, course.id);

  const skill = oneOrThrow(
    await admin.from("skills").select("id").eq("code", input.skillCode).maybeSingle(),
  );
  if (!skill) {
    throw new MediaValidationError("The skill code does not match any skill.");
  }

  const link = oneOrThrow(
    await admin
      .from("course_skills")
      .select("skill_id")
      .eq("course_id", course.id)
      .eq("skill_id", skill.id)
      .maybeSingle(),
  );
  if (!link) {
    throw new MediaValidationError("That skill is not part of that course.");
  }

  const exercise = oneOrThrow(
    await admin
      .from("exercises")
      .select("id, course_id")
      .eq("course_id", course.id)
      .eq("skill_id", skill.id)
      .eq("slug", input.exerciseSlug)
      .eq("exercise_type", input.exerciseType)
      .maybeSingle(),
  );
  if (!exercise) {
    throw new MediaValidationError("The exercise slug does not match any exercise in that skill.");
  }

  return { courseId: course.id, skillId: skill.id, exerciseId: exercise.id };
}

export async function createPendingAsset(args: {
  objectKey: string;
  mimeType: string;
  createdBy: string;
  assetKind?: "audio" | "image";
}): Promise<string> {
  const admin = await getSupabaseAdminClient();

  const created = oneOrThrow(
    await admin
      .from("media_assets")
      .insert({
        provider: "r2",
        object_key: args.objectKey,
        mime_type: args.mimeType,
        created_by: args.createdBy,
        upload_state: "pending",
        asset_kind: args.assetKind ?? "audio",
      })
      .select("id")
      .single(),
  );

  if (!created) {
    throw new Error("The media asset row was created but its id was not returned.");
  }

  return created.id;
}

export async function finalizeAsset(args: {
  mediaAssetId: string;
  sizeBytes: number;
  durationMs?: number;
}): Promise<void> {
  const admin = await getSupabaseAdminClient();

  const updated = oneOrThrow(
    await admin
      .from("media_assets")
      .update({
        size_bytes: args.sizeBytes,
        upload_state: "ready",
        ...(args.durationMs === undefined ? {} : { duration_ms: args.durationMs }),
      })
      .eq("id", args.mediaAssetId)
      .eq("upload_state", "pending")
      .select("id")
      .maybeSingle(),
  );

  if (!updated) {
    throw new Error(`No media asset row with id ${args.mediaAssetId} to finalize.`);
  }
}

export async function attachAssetToItem(
  args: {
    mediaAssetId: string;
    exerciseItemId: string;
    startMs?: number;
    endMs?: number;
  },
  actor: MediaActor,
): Promise<string> {
  const admin = await getSupabaseAdminClient();

  const asset = oneOrThrow(
    await admin
      .from("media_assets")
      .select("id, upload_state, duration_ms, created_by, object_key")
      .eq("id", args.mediaAssetId)
      .maybeSingle(),
  );

  if (!asset) {
    throw new MediaValidationError(`No media asset with id ${args.mediaAssetId}.`);
  }

  if (asset.upload_state !== "ready") {
    throw new MediaValidationError(
      `Media asset ${args.mediaAssetId} is still uploading. Finish the upload before attaching it.`,
    );
  }

  const startMs = args.startMs ?? 0;
  const endMs = args.endMs ?? asset.duration_ms;

  if (endMs === null || endMs === undefined) {
    throw new MediaValidationError(
      `The length of media asset ${args.mediaAssetId} is unknown, so both startMs and endMs are required.`,
    );
  }

  if (!Number.isInteger(startMs) || startMs < 0 || !Number.isInteger(endMs)) {
    throw new MediaValidationError(
      `The bounds for media asset ${args.mediaAssetId} must be whole numbers of milliseconds.`,
    );
  }

  if (endMs <= startMs) {
    throw new MediaValidationError(
      `The end of the segment for media asset ${args.mediaAssetId} must be after its start.`,
    );
  }

  if (asset.duration_ms !== null && endMs > asset.duration_ms) {
    throw new MediaValidationError(
      `The segment for media asset ${args.mediaAssetId} ends at ${endMs} ms, past the end of the recording at ${asset.duration_ms} ms.`,
    );
  }

  const item = oneOrThrow(
    await admin
      .from("exercise_items")
      .select("id, exercise_id")
      .eq("id", args.exerciseItemId)
      .maybeSingle(),
  );
  if (!item) {
    throw new MediaValidationError(`No exercise item with id ${args.exerciseItemId}.`);
  }

  const exercise = oneOrThrow(
    await admin
      .from("exercises")
      .select("id, course_id, is_published")
      .eq("id", item.exercise_id)
      .maybeSingle(),
  );
  if (!exercise) throw new MediaValidationError("The exercise is no longer available.");
  await assertCourseStaff(actor, exercise.course_id);
  if (exercise.is_published) {
    throw new MediaValidationError("Unpublish this exercise before changing its audio.");
  }

  let courseSlug: string | undefined;
  if (exercise.course_id) {
    const course = oneOrThrow(
      await admin.from("courses").select("slug").eq("id", exercise.course_id).maybeSingle(),
    );
    courseSlug = course?.slug;
  }
  await assertAssetUsableByActor(actor, asset, courseSlug);

  const segment = oneOrThrow(
    await admin
      .from("media_segments")
      .insert({ media_asset_id: args.mediaAssetId, start_ms: startMs, end_ms: endMs })
      .select("id")
      .single(),
  );

  if (!segment) {
    throw new Error("The media segment row was created but its id was not returned.");
  }

  const linked = oneOrThrow(
    await admin
      .from("exercise_items")
      .update({ media_segment_id: segment.id })
      .eq("id", args.exerciseItemId)
      .select("id")
      .maybeSingle(),
  );

  if (!linked) {
    throw new Error(`Exercise item ${args.exerciseItemId} could not be linked to segment ${segment.id}.`);
  }

  return segment.id;
}

export type CatalogCourse = { slug: string; name: string };
export type CatalogSkill = { code: string; name: string; courseSlugs: string[] };
export type CatalogExercise = {
  id: string;
  slug: string;
  title: string;
  exerciseType: string;
  skillCode: string;
  courseSlug?: string;
  isPublished: boolean;
};
export type CatalogItem = { id: string; exerciseId: string; position: number; prompt: string | null };
export type UploadCatalog = {
  courses: CatalogCourse[];
  skills: CatalogSkill[];
  exercises: CatalogExercise[];
  items: CatalogItem[];
};

function listOrThrow<T>(result: PostgrestResponse<T>): T[] {
  if (result.error) throw result.error;
  return result.data ?? [];
}

export async function readUploadCatalog(actor: MediaActor): Promise<UploadCatalog> {
  const admin = await getSupabaseAdminClient();
  const assignedCourseIds = await getAuthorizedCourseIds(actor, admin);

  if (actor.role === "teacher" && !assignedCourseIds.length) {
    return { courses: [], skills: [], exercises: [], items: [] };
  }

  const coursesQuery =
    actor.role === "admin"
      ? admin.from("courses").select("id, slug, name").order("slug")
      : admin.from("courses").select("id, slug, name").in("id", assignedCourseIds).order("slug");

  const linksQuery =
    actor.role === "admin"
      ? admin.from("course_skills").select("course_id, skill_id")
      : admin.from("course_skills").select("course_id, skill_id").in("course_id", assignedCourseIds);

  const exercisesQuery =
    actor.role === "admin"
      ? admin
          .from("exercises")
          .select("id, slug, title, course_id, skill_id, exercise_type, is_published")
          .order("slug")
      : admin
          .from("exercises")
          .select("id, slug, title, course_id, skill_id, exercise_type, is_published")
          .in("course_id", assignedCourseIds)
          .order("slug");

  const [courseRows, skillRows, linkRows, exerciseRows, itemRows] = await Promise.all([
    coursesQuery,
    admin.from("skills").select("id, code, name").order("code"),
    linksQuery,
    exercisesQuery,
    admin.from("exercise_items").select("id, exercise_id, position, prompt").order("position"),
  ]);

  const courses = listOrThrow(courseRows);
  const skills = listOrThrow(skillRows);
  const links = listOrThrow(linkRows);
  const exercises = listOrThrow(exerciseRows);
  const draftIds = new Set(
    exercises.filter((exercise) => !exercise.is_published).map((exercise) => exercise.id),
  );
  const items = listOrThrow(itemRows).filter((item) => draftIds.has(item.exercise_id));

  const courseSlugById = new Map<string, string>();
  for (const course of courses) {
    courseSlugById.set(course.id, course.slug);
  }

  const codeBySkillId = new Map<string, string>();
  const courseSlugsBySkillId = new Map<string, string[]>();
  for (const skill of skills) {
    codeBySkillId.set(skill.id, skill.code);
    courseSlugsBySkillId.set(skill.id, []);
  }
  for (const link of links) {
    const courseSlug = courseSlugById.get(link.course_id);
    const skillSlugs = courseSlugsBySkillId.get(link.skill_id);
    if (courseSlug === undefined || skillSlugs === undefined) continue;
    skillSlugs.push(courseSlug);
  }

  return {
    courses: courses.map((course) => ({ slug: course.slug, name: course.name })),
    skills: skills.map((skill) => ({
      code: skill.code,
      name: skill.name,
      courseSlugs: courseSlugsBySkillId.get(skill.id) ?? [],
    })),
    exercises: exercises.map((exercise) => ({
      id: exercise.id,
      slug: exercise.slug,
      title: exercise.title,
      exerciseType: exercise.exercise_type,
      skillCode: codeBySkillId.get(exercise.skill_id) ?? "(unknown skill)",
      courseSlug: exercise.course_id ? courseSlugById.get(exercise.course_id) : undefined,
      isPublished: exercise.is_published,
    })),
    items: items.map((item) => ({
      id: item.id,
      exerciseId: item.exercise_id,
      position: item.position,
      prompt: item.prompt,
    })),
  };
}

export async function findVisibleAsset(
  mediaAssetId: string,
): Promise<{ id: string; durationMs: number | null } | null> {
  const supabase = await getSupabaseServerClient();

  const row = oneOrThrow(
    await supabase
      .from("media_assets")
      .select("id, duration_ms")
      .eq("id", mediaAssetId)
      .maybeSingle(),
  );

  return row ? { id: row.id, durationMs: row.duration_ms } : null;
}

export async function readAssetAsService(
  mediaAssetId: string,
  actor: MediaActor,
): Promise<StaffAsset | null> {
  const admin = await getSupabaseAdminClient();

  const row = oneOrThrow(
    await admin
      .from("media_assets")
      .select("object_key, mime_type, created_by, upload_state")
      .eq("id", mediaAssetId)
      .maybeSingle(),
  );

  if (!row) return null;

  await assertAssetUsableByActor(actor, row);

  return { objectKey: row.object_key, mimeType: row.mime_type, uploadState: row.upload_state };
}

export async function readObjectKeyAsService(mediaAssetId: string): Promise<string | null> {
  const admin = await getSupabaseAdminClient();

  const row = oneOrThrow(
    await admin.from("media_assets").select("object_key").eq("id", mediaAssetId).maybeSingle(),
  );

  return row?.object_key ?? null;
}

export async function linkMediaAssetToExercise(
  args: {
    mediaAssetId: string;
    exerciseId: string;
    partId?: string;
    exerciseItemId?: string;
    role: "part_audio" | "stimulus_image" | "option_image";
    slotKey?: string;
    altText?: string;
  },
  actor: MediaActor,
): Promise<string> {
  const admin = await getSupabaseAdminClient();

  const asset = oneOrThrow(
    await admin
      .from("media_assets")
      .select("id, upload_state, asset_kind, created_by, object_key")
      .eq("id", args.mediaAssetId)
      .maybeSingle(),
  );
  if (!asset) {
    throw new MediaValidationError(`No media asset with id ${args.mediaAssetId}.`);
  }
  if (asset.upload_state !== "ready") {
    throw new MediaValidationError(
      `Media asset ${args.mediaAssetId} is still uploading. Finish the upload before attaching it.`,
    );
  }
  const expectedKind = args.role === "part_audio" ? "audio" : "image";
  if (asset.asset_kind !== expectedKind) {
    throw new MediaValidationError(
      `Media asset ${args.mediaAssetId} is ${asset.asset_kind}, expected ${expectedKind} for ${args.role}.`,
    );
  }

  const exercise = oneOrThrow(
    await admin
      .from("exercises")
      .select("id, course_id, is_published")
      .eq("id", args.exerciseId)
      .maybeSingle(),
  );
  if (!exercise) {
    throw new MediaValidationError("The exercise is no longer available.");
  }
  await assertCourseStaff(actor, exercise.course_id);
  if (exercise.is_published) {
    throw new MediaValidationError("Unpublish this exercise before changing its media.");
  }

  let courseSlug: string | undefined;
  if (exercise.course_id) {
    const course = oneOrThrow(
      await admin.from("courses").select("slug").eq("id", exercise.course_id).maybeSingle(),
    );
    courseSlug = course?.slug;
  }
  await assertAssetUsableByActor(actor, asset, courseSlug);

  if (args.partId) {
    const part = oneOrThrow(
      await admin
        .from("exercise_parts")
        .select("id")
        .eq("id", args.partId)
        .eq("exercise_id", args.exerciseId)
        .maybeSingle(),
    );
    if (!part) {
      throw new MediaValidationError(`No exercise part with id ${args.partId} in this exercise.`);
    }
  }

  if (args.exerciseItemId) {
    const item = oneOrThrow(
      await admin
        .from("exercise_items")
        .select("id")
        .eq("id", args.exerciseItemId)
        .eq("exercise_id", args.exerciseId)
        .maybeSingle(),
    );
    if (!item) {
      throw new MediaValidationError(`No exercise item with id ${args.exerciseItemId} in this exercise.`);
    }
  }

  const slotKey = args.slotKey?.trim() || "main";
  const saved = oneOrThrow(
    await admin
      .from("exercise_media_links")
      .upsert(
        {
          exercise_id: args.exerciseId,
          part_id: args.partId ?? null,
          exercise_item_id: args.exerciseItemId ?? null,
          media_asset_id: args.mediaAssetId,
          role: args.role,
          slot_key: slotKey,
          alt_text: args.altText ?? null,
        },
        { onConflict: "exercise_id,role,slot_key,part_id,exercise_item_id" },
      )
      .select("id")
      .single(),
  );
  if (!saved) {
    throw new Error("The exercise media link was not returned.");
  }
  return saved.id;
}

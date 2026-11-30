import type { PostgrestResponse, PostgrestSingleResponse } from "@supabase/supabase-js";

import { canStaffManageCourse, getAuthorizedCourseIds } from "@/lib/auth/course-access";
import { MediaValidationError } from "@/lib/media/errors";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { getSupabaseServerClient } from "@/lib/supabase/server";

/**
 * The only module in the application that touches the media tables.
 *
 * Not the only one that touches PostgreSQL -- `src/lib/auth/` reads and writes `profiles`
 * through the cookie-scoped client, and legitimately so. The narrower claim is the one worth
 * making, because it is the one that stays true as the application grows: every read and every
 * write against `media_assets` and `media_segments` happens in this file.
 *
 * `storage.ts` is the mirror image: the only module that talks to R2. The split is the point, not
 * tidiness. "Authorization happened before this key was signed" is checkable by reading two short
 * import lists rather than every call path, and `finalizeUpload` needs both systems at once, which
 * is why it is orchestrated in `actions.ts` rather than buried in either module -- an I/O boundary
 * that hides inside a helpers file stops being visible in the call graph at all.
 *
 * Nothing here imports R2, and nothing here makes an authorization decision from a request body.
 * Three properties hold across the module:
 *
 * - Every query names its columns. `authenticated` holds only a column-scoped grant on the media
 *   tables (spec §8.1), so PostgREST answers `select *` with an error rather than a row. Naming
 *   them also keeps a query from silently asking for `object_key` through a grant meant to hide it.
 * - Every write goes through the service role, and that is now enforced by the database rather than
 *   only by this module's discipline: `authenticated` holds no INSERT, UPDATE or DELETE on either
 *   media table (migration `20261004221034`), so there is no cookie-scoped path to a write for a
 *   future edit to reach for. `findVisibleAsset` is the sole reason the cookie client is imported
 *   here at all.
 * - The two clients are chosen per question, and the choice is the authorization model. Reads that
 *   a policy must decide use the cookie-scoped client, so zero rows *is* the denial. Reads that
 *   follow an already-made decision -- a role check, or a row RLS has just admitted -- use the
 *   service role, which bypasses RLS entirely and is therefore only ever safe for a question that
 *   was answered first.
 * - `object_key` is never accepted as input. It is written once, by `createPendingAsset`, from a
 *   key `buildMediaObjectKey` minted; every other read of it is an output of a decision.
 */

/** The three ids a validated course/skill/exercise triple resolves to. */
export type UploadTarget = {
  courseId: string;
  skillId: string;
  exerciseId: string;
};

export type MediaActor = { id: string; role: string };

/** Enforces course-scoped staff access (`admin` or assigned `teacher`) before touching course media. */
async function assertCourseStaff(actor: MediaActor, courseId: string | null | undefined) {
  const admin = await getSupabaseAdminClient();
  if (!(await canStaffManageCourse(actor, courseId, admin))) {
    throw new MediaValidationError("This content is not available for your account.");
  }
}

/**
 * Verifies that `actor` may finalize or attach an asset: admins may use any asset, while teachers
 * may use assets they uploaded or assets stored under a course prefix they are assigned to co-teach.
 */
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

/**
 * What `finalizeUpload` needs from an asset row, and nothing else.
 *
 * Two fields, which is a deliberate limit rather than a convenience. The key is what R2 is asked
 * about, and the recorded MIME type is what that answer is compared against; `finalizeUpload` reads
 * nothing else. A function reached through the service role should not fetch `upload_state`,
 * `duration_ms` and `id` for a caller that will not look at them, because the next caller inherits
 * whatever the first one happened to need. Asking for a column is a decision someone has to make
 * on purpose; the alternative is a decision made once and never revisited.
 *
 * `mimeType` stays `string | null` rather than `AllowedAudioMimeType`: the column is nullable text
 * and rows can predate this pipeline. Narrowing it to the union here would be a cast that hides
 * exactly the case finalize has to handle, where the recorded type cannot match what R2 stored.
 */
export type StaffAsset = {
  objectKey: string;
  mimeType: string | null;
  uploadState: string;
};

/**
 * Unwraps a single-row query, keeping "absent" and "broken" apart.
 *
 * `maybeSingle()` reports an absent row as `null` and a failed one as a populated `error`, and the
 * two demand opposite responses: absent is a validation failure the caller can explain to a
 * teacher, broken is an outage that must not be dressed up as "no such course". Collapsing them --
 * by reading `data` and ignoring `error` -- is how a database blip becomes a support ticket about
 * a course that has existed since Phase 01.
 */
function oneOrThrow<T>(result: PostgrestSingleResponse<T>): T | null {
  if (result.error) throw result.error;
  return result.data;
}

/**
 * Resolves the course, skill and exercise an upload is filed under.
 *
 * All three lookups run before any row is written, which is what makes a rejected request leave
 * nothing behind (spec §4.1). The builder in `object-key.ts` cannot do this work: it has no
 * database access, so validating there would have to be trusted rather than enforced.
 *
 * Publication is deliberately not consulted. A teacher has to be able to prepare audio for an
 * exercise that is still a draft, and refusing here would mean uploading after publishing --
 * reversing the order the whole content workflow depends on.
 *
 * `course_skills` verifies that the skill is linked to the named course, and `assertCourseStaff`
 * ensures the actor is an admin or a teacher assigned to `course.id`. Without those checks, a
 * valid skill or unassigned course could mint a key under another course's path.
 *
 * `exercise_type` is part of the exercise lookup because the unique key on `exercises` is
 * `(course_id, skill_id, slug, exercise_type)` -- two exercises under one course and skill may
 * legitimately share a slug for different types, which a narrower key did not allow. Leaving the
 * predicate out would not make the lookup ambiguous so much as broken: `maybeSingle()` refuses two
 * rows rather than picking one, so a second exercise under a skill turned every upload into a
 * store error. The key is unaffected -- it is built from the slugs, which `buildMediaObjectKey` has
 * already proven safe to put in a path -- so what the type buys here is a single row, not a
 * different path.
 */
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

/**
 * Writes the `pending` row, and is the only writer of one.
 *
 * `created_by` is a parameter rather than something read from a session inside this module
 * because the session is the caller's business: `register.ts` takes no cookies and cannot be sure
 * which identity is in play. The caller passes the profile `requireRole` returned, which is the
 * only identity source in the application (`AGENTS.md` §4). What must never happen is a
 * client-supplied `user_id` reaching this column, and the signature makes that a type error
 * rather than a review item.
 *
 * `pending` means "the key is minted, the bytes may not exist yet" -- the row is created before
 * the PUT so that a dropped upload can be retried against the same id instead of orphaning an
 * object nobody points at (spec §5).
 */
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
    // `single()` on a fresh insert cannot come back empty; reaching here means the row was
    // written and the response was lost, which is the one case where saying so is worth the noise.
    throw new Error("The media asset row was created but its id was not returned.");
  }

  return created.id;
}

/**
 * Records what R2 actually holds, and moves the row to `ready`.
 *
 * `size_bytes` comes from the caller because only R2 knows it -- the declared size was client
 * input (spec §4.2). `object_key` is never written here, and never anywhere else after creation:
 * the key is what the row points at, so rewriting it would silently redirect an existing row at
 * whatever object happened to be signed next.
 *
 * `durationMs` is written only when supplied, so a finalize that does not know the length leaves
 * the column alone instead of overwriting a value a previous finalize recorded.
 */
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

/**
 * Points an exercise item at the span of a `ready` asset it should play.
 *
 * The state check is here rather than in the action because only this function can see the row, and
 * it is the check that matters: a `pending` asset has a key but no bytes, so a segment pointing at
 * one produces an item that silently plays nothing (review focus 4).
 *
 * The bounds are resolved here for the same reason -- `endMs` defaults to the asset's recorded
 * duration, which is only known here. When that duration is unknown the caller must supply both
 * bounds, because a guessed `end_ms` plays the wrong span of audio and nothing downstream would
 * report it.
 *
 * The item is confirmed before the segment is inserted (spec §4.3 order), so a mistyped id cannot
 * leave a segment row pointing at nothing. The update afterwards is the last write and is not
 * compensated on failure: the only way it matches no row is a concurrent delete, and that segment
 * is inert rather than harmful, which is the same treatment orphaned `pending` rows get.
 */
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

  // Only course-authorized staff may modify draft audio (admins or assigned co-teachers).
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

  // `maybeSingle()` is what turns "the item was deleted between the check above and here" into a
  // thrown error rather than a silent success that reports a link that does not exist.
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

/** One course a teacher can file audio under, identified by the slug the object key is built from. */
export type CatalogCourse = { slug: string; name: string };

/**
 * One skill, carrying the courses it is taught in.
 *
 * `courseSlugs` rather than a single `courseSlug` because `course_skills` is many-to-many and the
 * same skill genuinely appears in several courses. The join happens here so the Client Component
 * that filters the dropdowns never needs the link table.
 */
export type CatalogSkill = { code: string; name: string; courseSlugs: string[] };

/**
 * One exercise, carrying its skill's `code` rather than its `skill_id`.
 *
 * The code is what `requestUploadUrl` takes and what the object key contains, so resolving it here
 * means the browser only ever holds identifiers the action can act on directly.
 *
 * `exerciseType` is carried for exactly the same reason: the teacher page has to name an exercise
 * by its slug and its type together, because the unique key on `exercises` is
 * `(course_id, skill_id, slug, exercise_type)` and two exercises in one course and skill may share
 * a slug. A page that offered only the slug would render two indistinguishable rows, and the action
 * it posts to would refuse both until one of them was removed.
 *
 * `isPublished` is carried rather than filtered on, so the teacher UI can label a draft. Drafts are
 * included deliberately: audio is prepared before an exercise is published, and a page that hid
 * them would make the only correct order impossible (spec §4.1).
 */
export type CatalogExercise = {
  id: string;
  slug: string;
  title: string;
  exerciseType: string;
  skillCode: string;
  courseSlug?: string;
  isPublished: boolean;
};

/** One exercise item, which is the thing audio is ultimately attached to. */
export type CatalogItem = { id: string; exerciseId: string; position: number; prompt: string | null };

/**
 * Everything the teacher upload page needs to offer as a choice, in one read.
 *
 * Returned flat rather than as a nested tree because the three dropdowns cascade and each level is
 * a different question: which course, which skill in it, which exercise in that. A nested structure
 * would force the component to walk it on every keystroke of a selection change, and the client is
 * where this data is used.
 *
 * Columns are named one by one, as everywhere in this module, and none of these reads is
 * `object_key` or any other media column: this is catalog content for a teacher, not asset state.
 */
export type UploadCatalog = {
  courses: CatalogCourse[];
  skills: CatalogSkill[];
  exercises: CatalogExercise[];
  items: CatalogItem[];
};

/**
 * Unwraps a list query, keeping "absent" and "broken" apart for the same reason `oneOrThrow` does.
 *
 * A failed list query is not an empty list: `error` is populated and `data` is `null`, so reading
 * `data` alone would render an empty page and tell the teacher they have no exercises.
 */
function listOrThrow<T>(result: PostgrestResponse<T>): T[] {
  if (result.error) throw result.error;
  return result.data ?? [];
}

/**
 * Reads the upload catalog scoped to `actor`: courses, skills, exercises and draft items.
 *
 * Five queries in parallel rather than one nested select, for a reason worth stating:
 * `course_skills` and `exercises` are both many-to-one from the child's side, so a single `select`
 * would have to nest four levels and then be flattened again in JavaScript, with the relationship
 * names as string keys in an untyped result. Five flat selects join in code, where the compiler
 * checks the columns and a schema change is a type error rather than an `undefined` at runtime.
 *
 * Service role, like every other read here: the caller is a teacher or admin that has already passed
 * `requireRole` and course scoping filters (`assignedCourseIds`), and this is the page that has to
 * show drafts. RLS would return the published subset and no drafts, which is precisely the content
 * this page exists to manage.
 *
 * Not authorized here on purpose. Every other function in this module is reached through an action
 * that authorizes first; this one is reached from a Server Component that does the same thing with
 * `requireRole` before calling it. Adding a second role check here would mean the caller and the
 * callee each holding the list of allowed roles, which is the thing that drifts.
 */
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

  // Both maps are built by one pass over each source table rather than by a lookup per exercise:
  // `resolveUploadTarget` resolved the same triple one row at a time, and the difference matters
  // only once there are hundreds of exercises -- but it is the difference between linear work and a
  // scan per row, and the code is not longer for it.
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
    // Both halves can be missing from the maps only if a row was deleted between two of the queries
    // above, which is why the checks are `continue` rather than a throw: the link is gone, so
    // there is nothing to attach, and dropping it leaves the rest of the catalog intact.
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
      // Part of the exercise's identity on the teacher page, not decoration: two exercises under
      // one course and skill can share a slug, and a dropdown that named them by slug alone could
      // not tell them apart.
      exerciseType: exercise.exercise_type,
      // A skill deleted while its exercises survived is impossible under the foreign key, so the
      // fallback names the anomaly rather than inventing a code the upload action would then reject
      // with a much less specific message.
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

/**
 * Reads an asset through the **cookie-scoped** client, and lets RLS decide.
 *
 * This is the authorization boundary for playback, and the reason is structural rather than
 * conventional: the caller is the session's own identity, so the query runs as `authenticated`
 * under the §8.1 policies and returns the rows that identity may see. Zero rows is therefore the
 * database saying no -- not an application-side guess -- and `null` is returned without a reason,
 * because the reason is what a caller would otherwise learn by comparing answers.
 *
 * The service role cannot be used here. It bypasses RLS, so every row would come back and
 * "authorization" would be a comment.
 *
 * Columns are named rather than starred: `authenticated` holds a column-scoped grant on
 * `media_assets`, so PostgREST rejects `select *` outright. `object_key` is not among them, which
 * is why this function cannot leak the key even if a caller asked it to.
 */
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

// Cap filter size so large exercises keep the PostgREST request URL within proxy limits.
const MEDIA_READ_BATCH_SIZE = 100;

async function readAssetBatches<T>(
  assetIds: readonly string[],
  query: (ids: string[]) => PromiseLike<PostgrestResponse<T>>,
): Promise<T[]> {
  const ids = [...new Set(assetIds)];
  const rows: T[] = [];
  for (let start = 0; start < ids.length; start += MEDIA_READ_BATCH_SIZE) {
    const { data, error } = await query(ids.slice(start, start + MEDIA_READ_BATCH_SIZE));
    if (error) throw error;
    rows.push(...data);
  }
  return rows;
}

export async function findVisibleAssets(assetIds: readonly string[]) {
  const db = await getSupabaseServerClient();
  return readAssetBatches(assetIds, (ids) =>
    db.from("media_assets").select("id, duration_ms").in("id", ids),
  );
}

/** The caller must authorize every supplied ID before using the service role. */
export async function readPlaybackAssetsAsService(assetIds: readonly string[]) {
  const admin = getSupabaseAdminClient();
  return readAssetBatches(assetIds, (ids) =>
    admin.from("media_assets").select("id, object_key, duration_ms, upload_state").in("id", ids),
  );
}

/**
 * Reads an asset's finalize columns through the **service role**.
 *
 * The rule this function exists under is one line: only ever call it for an id that
 * `findVisibleAsset` has already returned, or after `requireRole` has passed. The service role
 * bypasses RLS, so this call can see a draft, a pending row and an unpublished exercise's audio
 * alike. Its safety is entirely borrowed from the decision made before it -- the two-step shape in
 * `createPlaybackUrl` is what makes "authorization happened before the key was read" true, and
 * collapsing the two steps would make it a comment.
 *
 * Used by the staff path (`finalizeUpload`), which has already decided by role and course access.
 * `StaffAsset` explains why the select is limited to these columns rather than the whole row.
 */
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

/**
 * Reads `object_key` alone, through the **service role**.
 *
 * The narrower of the two service-role reads, and the one playback uses, because a caller that has
 * been proven entitled to hear a recording needs the key and nothing else: `findVisibleAsset`
 * already handed it the id and the duration, and this call returns the secret-bearing column
 * alone. The same rule as `readAssetAsService` applies -- only for an id already proven visible --
 * and it is repeated here because the two functions are the ones a future edit would reach for
 * first.
 *
 * The key comes back as an unbranded `string`. Presigning takes a `MediaObjectKey`, so the cast at
 * the call site is unavoidable and is safe in exactly one way: this value came from a row, never
 * from a request body. That distinction is the reason the cast is here and nowhere else.
 */
export async function readObjectKeyAsService(mediaAssetId: string): Promise<string | null> {
  const admin = await getSupabaseAdminClient();

  const row = oneOrThrow(
    await admin.from("media_assets").select("object_key").eq("id", mediaAssetId).maybeSingle(),
  );

  return row?.object_key ?? null;
}

/**
 * Links a ready audio or image asset to a course-authorized draft exercise, part, or item.
 */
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

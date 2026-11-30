import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { isUrlExpiringSoon } from "@/features/exercises/test-runner/audio-state";
import { PLAYBACK_URL_TTL_SECONDS } from "@/lib/media/limits";

import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/database.types";

/**
 * RLS and constraint integration tests for the Phase 02 media tables.
 *
 * Fixtures are written with the service role; every authorization assertion runs as `anon` or
 * `authenticated`. Asserting through the service role would pass no matter how broken the
 * policies are, because service_role bypasses RLS. See AGENTS.md section 6.
 *
 * Every select names its columns. PostgREST rejects `select *` on `media_assets` now that
 * `authenticated` holds only a column-scoped grant, and naming them keeps a test from passing
 * because it never asked for the column it was meant to be blocked from.
 *
 * Runs against whichever project the environment points at, so the same suite covers
 * the local stack and the hosted project.
 */

/**
 * Two stubs, both scoped to the one Server Action this file calls.
 *
 * `requireRole` reads the session through `next/headers` cookies, which does not exist outside a
 * Next.js request, and `redirect` throws through a Next.js runtime that also does not. Both are
 * substituted so `attachMediaToItem` itself runs for real -- its Zod parse, `register.ts` in full
 * and the real database underneath -- while the role check, which is authorization rather than
 * anything about the media tables, stays where it is tested: the grant tests below assert it as
 * `authenticated`, and `actions.test.ts` asserts the action's own use of it.
 */
vi.mock("@/lib/auth/require-role", () => ({
  requireRole: async () => ({ id: ids.teacher, role: "teacher", display_name: null }),
}));

vi.mock("next/navigation", () => ({
  redirect: (target: string) => {
    throw new Error(`NEXT_REDIRECT:${target}`);
  },
}));

vi.mock("server-only", () => ({}));

const sessionClient = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: sessionClient }));

// Imported after the mocks, which are hoisted above every static import by the Vitest transform.
const { attachMediaToItem } = await import("@/lib/media/actions");
const { loadVisibleMediaPlayback } = await import("@/lib/media/playback");

const RUN = process.env.RUN_INTEGRATION === "1";
const stamp = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
const PASSWORD = "integration-password-1";

let admin: SupabaseClient<Database>;
let anon: SupabaseClient<Database>;

const ids = {
  course: "",
  student: "",
  teacher: "",
  skill: "",
  publishedExercise: "",
  draftExercise: "",
  revokedExercise: "",
  publishedItem: "",
  pendingItem: "",
  draftItem: "",
  revokedItem: "",
  writeItem: "",
  boundsItem: "",
  attachedItem: "",
  publishedAsset: "",
  pendingAsset: "",
  draftAsset: "",
  revokedAsset: "",
  writeAsset: "",
  writeSegment: "",
  boundsAsset: "",
  publishedSegment: "",
  draftSegment: "",
  revokedSegment: "",
};

async function createUser(email: string, password: string): Promise<string> {
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error || !data.user) throw error ?? new Error("no user returned");
  return data.user.id;
}

/** A client holding a real user session, so requests execute as `authenticated`. */
async function signInAs(email: string, password: string): Promise<SupabaseClient<Database>> {
  const client = createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return client;
}

/**
 * media_assets.object_key is NOT NULL and constrained by media_assets_object_key_safe, so a
 * fixture cannot use a placeholder. Phase 03 introduces `buildMediaObjectKey`; until it exists
 * this builds the same shape directly.
 */
function objectKeyFor(label: string): string {
  return `courses/pet/skills/media-rls/audio/${label}-${randomUUID()}.mp3`;
}

/**
 * Every key `createAsset` minted, by asset id.
 *
 * Needed by the `UPDATE object_key` denial, which is proved by the key being *unchanged*: a test
 * that only asserted the error would pass just as happily against a key that had been rewritten
 * first and refused second, or against a fixture whose key it had never recorded.
 */
const mintedKeys = new Map<string, string>();

/**
 * A `media_assets` row on its own, with no segment and no item pointing at it.
 *
 * Split out of `attachAsset` because two of the assertions below need an asset that is reachable
 * by nobody: the write-denial tests must not have their fixture's visibility be the variable, and
 * the bounds tests must be able to prove that a refused attach wrote no segment at all.
 *
 * The minted key comes back with the id for the same reason the `attachAsset` ids do -- the
 * `UPDATE object_key` denial is proved by the key being *unchanged*, which needs the original.
 */
async function createAsset(opts: {
  label: string;
  uploadState?: "pending" | "ready";
  durationMs?: number | null;
  createdBy?: string;
}): Promise<{ assetId: string; objectKey: string }> {
  const objectKey = objectKeyFor(opts.label);

  const { data, error } = await admin
    .from("media_assets")
    .insert({
      object_key: objectKey,
      mime_type: "audio/mpeg",
      upload_state: opts.uploadState ?? "ready",
      duration_ms: opts.durationMs === undefined ? 1000 : opts.durationMs,
      size_bytes: 2048,
      created_by: opts.createdBy ?? null,
    })
    .select("id")
    .single();
  if (error) throw error;

  mintedKeys.set(data!.id, objectKey);
  return { assetId: data!.id, objectKey };
}

/**
 * An asset, its segment, and the item link that makes it reachable.
 *
 * The policy chain is exercises -> exercise_items -> media_segments -> media_assets, so an
 * unattached asset is denied for a reason the tests cannot tell apart from the one under
 * test. Errors are thrown rather than ignored for the same reason: a silently missing
 * fixture reads as a broken policy.
 *
 * Both ids come back because the two tables are asserted separately: media_assets and
 * media_segments have their own policies, and either can be denied for a reason that has
 * nothing to do with the other.
 */
async function attachAsset(opts: {
  label: string;
  uploadState: "pending" | "ready";
  itemId: string;
}): Promise<{ assetId: string; segmentId: string }> {
  const ready = opts.uploadState === "ready";

  const { assetId } = await createAsset({
    label: opts.label,
    uploadState: opts.uploadState,
    // A pending row is a sign that never completed, so its real duration and size are
    // still unknown. See notes/future-work.md on reaping these.
    durationMs: ready ? 1000 : null,
  });

  const { data: segment, error: segmentError } = await admin
    .from("media_segments")
    .insert({ media_asset_id: assetId, start_ms: 0, end_ms: 1000, position: 1 })
    .select("id")
    .single();
  if (segmentError) throw segmentError;

  const { error: linkError } = await admin
    .from("exercise_items")
    .update({ media_segment_id: segment!.id })
    .eq("id", opts.itemId);
  if (linkError) throw linkError;

  return { assetId, segmentId: segment!.id };
}

beforeAll(async () => {
  if (!RUN) return;

  admin = getSupabaseAdminClient();

  anon = createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );

  ids.student = await createUser(`media-rls-s-${stamp}@example.com`, PASSWORD);
  ids.teacher = await createUser(`media-rls-t-${stamp}@example.com`, PASSWORD);

  // Roles are never assignable through the UI, so promotion here is an operator act.
  await admin.from("profiles").update({ role: "teacher" }).eq("id", ids.teacher);

  const { data: course } = await admin
    .from("courses")
    .insert({ slug: `media-rls-course-${stamp}`, name: "Media RLS course", is_published: true })
    .select("id")
    .single();
  ids.course = course!.id;

  const { data: skill } = await admin
    .from("skills")
    .upsert({ code: `MEDIA-RLS-${stamp}`, name: "Media RLS fixture" }, { onConflict: "code" })
    .select("id")
    .single();
  ids.skill = skill!.id;

  await admin.from("course_skills").insert({ course_id: ids.course, skill_id: ids.skill });
  await admin.from("teacher_courses").insert({ teacher_id: ids.teacher, course_id: ids.course });
  await admin.from("enrollments").insert({ user_id: ids.student, course_id: ids.course, status: "active" });

  // Publication is the only thing separating the two exercises, so both must exist for the
  // draft assertion to mean anything.
  const { data: published } = await admin
    .from("exercises")
    .insert({
      course_id: ids.course,
      skill_id: ids.skill,
      slug: `media-rls-published-${stamp}`,
      title: "Published",
      exercise_type: "dictation",
      is_published: false,
      created_by: ids.teacher,
    })
    .select("id")
    .single();
  ids.publishedExercise = published!.id;

  const { data: draft } = await admin
    .from("exercises")
    .insert({
      course_id: ids.course,
      skill_id: ids.skill,
      slug: `media-rls-draft-${stamp}`,
      title: "Draft",
      exercise_type: "dictation",
      is_published: false,
      created_by: ids.teacher,
    })
    .select("id")
    .single();
  ids.draftExercise = draft!.id;

  // The pending asset needs a second item on the *published* exercise, so it is denied by
  // upload_state alone rather than by publication.
  const { data: publishedItems } = await admin
    .from("exercise_items")
    .insert([
      { exercise_id: ids.publishedExercise, position: 1, content: { text: "ready" } },
      { exercise_id: ids.publishedExercise, position: 2, content: { text: "pending" } },
    ])
    .select("id");
  ids.publishedItem = publishedItems![0].id;
  ids.pendingItem = publishedItems![1].id;

  const { data: draftItem } = await admin
    .from("exercise_items")
    .insert({ exercise_id: ids.draftExercise, position: 1, content: { text: "ready" } })
    .select("id")
    .single();
  ids.draftItem = draftItem!.id;

  const readyAsset = await attachAsset({
    label: "ready",
    uploadState: "ready",
    itemId: ids.publishedItem,
  });
  ids.publishedAsset = readyAsset.assetId;
  ids.publishedSegment = readyAsset.segmentId;

  const pendingAsset = await attachAsset({
    label: "pending",
    uploadState: "pending",
    itemId: ids.pendingItem,
  });
  ids.pendingAsset = pendingAsset.assetId;

  const draftAsset = await attachAsset({
    label: "draft",
    uploadState: "ready",
    itemId: ids.draftItem,
  });
  ids.draftAsset = draftAsset.assetId;
  ids.draftSegment = draftAsset.segmentId;

  // A third exercise, for the test that *changes* publication rather than comparing two rows
  // against one policy. Its own fixture is the point: unpublishing is a write, so a test that
  // borrowed `ids.publishedExercise` would leave every later assertion in this file depending on
  // whether it ran before or after that write. Vitest runs a file's tests in order, which makes
  // such a dependency invisible until someone reorders them.
  const { data: revoked } = await admin
    .from("exercises")
    .insert({
      course_id: ids.course,
      skill_id: ids.skill,
      slug: `media-rls-revoked-${stamp}`,
      title: "Revocable",
      exercise_type: "dictation",
      is_published: false,
      created_by: ids.teacher,
    })
    .select("id")
    .single();
  ids.revokedExercise = revoked!.id;

  const { data: revokedItem } = await admin
    .from("exercise_items")
    .insert({ exercise_id: ids.revokedExercise, position: 1, content: { text: "revoked" } })
    .select("id")
    .single();
  ids.revokedItem = revokedItem!.id;

  const revokedAsset = await attachAsset({
    label: "revoked",
    uploadState: "ready",
    itemId: ids.revokedItem,
  });
  ids.revokedAsset = revokedAsset.assetId;
  ids.revokedSegment = revokedAsset.segmentId;

  // The write-denial fixture. It hangs off the *draft* exercise at its own position so that the
  // row is denied to a student by publication and to a teacher only by the missing grant -- two
  // independent questions, and one item cannot answer both at once. Reusing `ids.draftItem` would
  // have repointed it and quietly changed what the draft-read tests above mean.
  const { data: extraItems } = await admin
    .from("exercise_items")
    .insert([
      { exercise_id: ids.draftExercise, position: 2, content: { text: "write" } },
      { exercise_id: ids.draftExercise, position: 3, content: { text: "bounds" } },
      { exercise_id: ids.draftExercise, position: 4, content: { text: "attached" } },
    ])
    .select("id");
  ids.writeItem = extraItems![0].id;
  ids.boundsItem = extraItems![1].id;
  ids.attachedItem = extraItems![2].id;

  const writeAsset = await attachAsset({
    label: "write",
    uploadState: "ready",
    itemId: ids.writeItem,
  });
  ids.writeAsset = writeAsset.assetId;
  ids.writeSegment = writeAsset.segmentId;

  // Unattached on purpose, and `ready` with a known duration, so `attachMediaToItem` has
  // something real to accept or refuse. Nothing reaches it through RLS either way, which is
  // what makes "a refused attach wrote no segment" a checkable claim.
  const boundsAsset = await createAsset({ label: "bounds", durationMs: 1000, createdBy: ids.teacher });
  ids.boundsAsset = boundsAsset.assetId;
  const publication = await admin.from("exercises").update({is_published: true}).in("id", [ids.publishedExercise, ids.revokedExercise]);
  if (publication.error) throw publication.error;
}, 60_000);

afterAll(async () => {
  if (!RUN || !admin) return;

  // Deleting the auth users cascades to profiles.
  for (const id of [ids.student, ids.teacher]) {
    if (id) await admin.auth.admin.deleteUser(id);
  }

  // Items cascade from exercises and segments cascade from assets, and the item -> segment
  // link is ON DELETE SET NULL, so neither root blocks the other.
  if (ids.publishedExercise) await admin.from("exercises").delete().eq("id", ids.publishedExercise);
  if (ids.draftExercise) await admin.from("exercises").delete().eq("id", ids.draftExercise);
  if (ids.revokedExercise) await admin.from("exercises").delete().eq("id", ids.revokedExercise);
  if (ids.skill) await admin.from("skills").delete().eq("id", ids.skill);
  if (ids.course) await admin.from("courses").delete().eq("id", ids.course);

  for (const id of [
    ids.publishedAsset,
    ids.pendingAsset,
    ids.draftAsset,
    ids.revokedAsset,
    ids.writeAsset,
    ids.boundsAsset,
  ]) {
    if (id) await admin.from("media_assets").delete().eq("id", id);
  }
}, 60_000);

describe.skipIf(!RUN)("RLS: student media read", () => {
  // All five granted columns, not just one. Task 5's playback path reads duration_ms and
  // size_bytes, and an over-narrow grant would otherwise surface as a broken audio player
  // rather than as a failing test here.
  it("sees a published asset row", async () => {
    const student = await signInAs(`media-rls-s-${stamp}@example.com`, PASSWORD);

    const { data, error } = await student
      .from("media_assets")
      .select("id, mime_type, duration_ms, size_bytes, created_at")
      .eq("id", ids.publishedAsset);

    expect(error).toBeNull();
    expect(data).toHaveLength(1);
    expect(data![0].id).toBe(ids.publishedAsset);
    expect(data![0].mime_type).toBe("audio/mpeg");
    expect(data![0].duration_ms).toBe(1000);
    expect(data![0].size_bytes).toBe(2048);
    expect(data![0].created_at).toBeTruthy();
  });

  it("cannot see a draft asset row", async () => {
    const student = await signInAs(`media-rls-s-${stamp}@example.com`, PASSWORD);

    const { data, error } = await student
      .from("media_assets")
      .select("id, mime_type")
      .eq("id", ids.draftAsset);

    expect(error).toBeNull();
    expect(data).toHaveLength(0);
  });

  it("signs the authorized members of a mixed batch once with short-lived URLs", async () => {
    const student = await signInAs(`media-rls-s-${stamp}@example.com`, PASSWORD);
    sessionClient.mockResolvedValue(student);
    const before = Date.now();
    const urls = await loadVisibleMediaPlayback([
      ids.draftAsset, ids.publishedAsset, ids.pendingAsset, ids.publishedAsset, ids.revokedAsset, randomUUID(),
    ]);

    expect(new Set(urls.keys())).toEqual(new Set([ids.publishedAsset, ids.revokedAsset]));
    for (const [assetId, { url, expiresAt }] of urls) {
      const signed = new URL(url);
      expect(signed.pathname.endsWith(`/${mintedKeys.get(assetId)}`)).toBe(true);
      expect(signed.searchParams.get("X-Amz-Expires")).toBe(String(PLAYBACK_URL_TTL_SECONDS));
      expect(isUrlExpiringSoon(expiresAt, before)).toBe(false);
      expect(isUrlExpiringSoon(expiresAt, Date.parse(expiresAt) + 1)).toBe(true);
    }
    await expect(loadVisibleMediaPlayback([ids.draftAsset, ids.pendingAsset])).resolves.toEqual(new Map());
  });

  // The column grant is what denies this, not RLS: row policies limit rows, not columns, so
  // without narrowing the grant this row's key would be readable by any signed-in student.
  // PostgREST reports the refusal as an error object rather than throwing.
  it("cannot read object_key", async () => {
    const student = await signInAs(`media-rls-s-${stamp}@example.com`, PASSWORD);

    const { data, error } = await student.from("media_assets").select("object_key");

    const denied = JSON.stringify(error);
    expect(error).not.toBeNull();
    expect(denied).toContain("permission denied");
    expect(denied).toContain("media_assets");
    expect(data).toBeNull();
  });

  it("cannot see a pending asset", async () => {
    // Attached to the published exercise, so publication cannot be what denies it: the row is
    // excluded by upload_state alone, because the object may not exist yet.
    const student = await signInAs(`media-rls-s-${stamp}@example.com`, PASSWORD);

    const { data, error } = await student
      .from("media_assets")
      .select("id, mime_type")
      .eq("id", ids.pendingAsset);

    expect(error).toBeNull();
    expect(data).toHaveLength(0);
  });

  // The two-column grant on media_segments exists so the exists() inside
  // media_assets_select_published can resolve. Asserting the table directly is the only way to
  // notice that RLS is off on it: with row security disabled, the second query returns the
  // draft segment and hands every signed-in student the segment-to-asset map of unpublished
  // exercises, while every media_assets assertion above keeps passing. Verified by mutation
  // against local -- disabling RLS flips this query from 0 rows to 1.
  //
  // Dropping media_segments_select_published is NOT enough to break it: RLS policies are
  // permissive-OR, and the Phase 01 media_segments_select_staff policy still denies a student.
  // So the first query is the half that pins the new policy, and the second only pins that
  // nothing has widened visibility.
  it("reads a segment of a published exercise, but not of a draft one", async () => {
    const student = await signInAs(`media-rls-s-${stamp}@example.com`, PASSWORD);

    const published = await student
      .from("media_segments")
      .select("id, media_asset_id")
      .eq("id", ids.publishedSegment);

    expect(published.error).toBeNull();
    expect(published.data).toHaveLength(1);
    expect(published.data![0].media_asset_id).toBe(ids.publishedAsset);

    const draft = await student
      .from("media_segments")
      .select("id, media_asset_id")
      .eq("id", ids.draftSegment);

    expect(draft.error).toBeNull();
    expect(draft.data).toHaveLength(0);
  });

  // The one assertion in this file that cannot be reached by comparing two rows, and the reason
  // the playback design in spec section 4.4 is sound rather than merely tidy.
  //
  // Every test above reads once. This one changes the policy's *input* between two reads by the
  // same session, so it proves the decision is taken per request: a student who already saw the
  // row stops seeing it the moment the exercise is withdrawn, with no re-login, no session copy
  // and nothing cached anywhere in this application. That is exactly what
  // `createPlaybackUrl` relies on -- it re-runs `findVisibleAsset` on every call and treats zero
  // rows as the denial, so a decision cached in a session or in a Server Component's memory would
  // silently outlive an unpublish and keep serving a draft's audio.
  it("revokes the view when the exercise is unpublished, and restores it on republish", async () => {
    const student = await signInAs(`media-rls-s-${stamp}@example.com`, PASSWORD);

    const published = await student
      .from("media_assets")
      .select("id, duration_ms")
      .eq("id", ids.revokedAsset);

    expect(published.error).toBeNull();
    expect(published.data).toHaveLength(1);

    // Written through the service role. A teacher unpublishing through the application's own
    // tooling runs as `authenticated` under `exercises_write_staff`, which RLS makes invisible
    // here for the same reason it is invisible to a student: the test is about the read policy,
    // and letting the write policy's grant decide whether it runs would couple two things that
    // can be verified separately.
    const { error: unpublishError } = await admin
      .from("exercises")
      .update({ is_published: false })
      .eq("id", ids.revokedExercise);
    expect(unpublishError).toBeNull();

    const withdrawn = await student
      .from("media_assets")
      .select("id, duration_ms")
      .eq("id", ids.revokedAsset);

    // No error: the row is filtered out, not refused. An error here would mean the grant changed
    // rather than the policy, and `findVisibleAsset` would report it as an outage -- the failure
    // mode spec section 9 separates from a denial so a working recording is not reported missing.
    expect(withdrawn.error).toBeNull();
    expect(withdrawn.data).toHaveLength(0);

    // The segment goes with it, which is the whole chain rather than one link of it: `media_segments`
    // has its own policy, and an unpublish that left the asset-to-segment map readable would hand a
    // student the id of a draft's recording even though the asset itself is denied.
    const withdrawnSegment = await student
      .from("media_segments")
      .select("id, media_asset_id")
      .eq("id", ids.revokedSegment);

    expect(withdrawnSegment.error).toBeNull();
    expect(withdrawnSegment.data).toHaveLength(0);

    // Republished, which leaves the fixture as `beforeAll` found it and -- the reason this is here
    // rather than stopping at the denial -- shows the same session sees the row again. One
    // direction is enough to catch a cached decision; both together say the answer is re-made per
    // request rather than remembered, and they catch the subtler bug where a first read latched
    // the outcome for the life of the client.
    const { error: republishError } = await admin
      .from("exercises")
      .update({ is_published: true })
      .eq("id", ids.revokedExercise);
    expect(republishError).toBeNull();

    const republished = await student
      .from("media_assets")
      .select("id, duration_ms")
      .eq("id", ids.revokedAsset);

    expect(republished.error).toBeNull();
    expect(republished.data).toHaveLength(1);
    expect(republished.data![0].id).toBe(ids.revokedAsset);
  });
});

describe.skipIf(!RUN)("RLS: staff media read", () => {
  it("reads a draft asset, but not its object key", async () => {
    const teacher = await signInAs(`media-rls-t-${stamp}@example.com`, PASSWORD);

    // `media_assets_select_staff` is untouched by the write revocation, so a teacher still reads
    // the draft row -- through the columns the grant leaves the role.
    const { data, error } = await teacher
      .from("media_assets")
      .select("id, mime_type")
      .eq("id", ids.draftAsset);

    expect(error).toBeNull();
    expect(data).toHaveLength(1);

    // A column grant applies to a role, not to a user, so nothing in a policy can widen it
    // back for staff. This is the assertion that keeps that property from being assumed:
    // without it, "teachers cannot read object_key" would be a claim in a comment that no test
    // checked, and widening the grant to include object_key would break nothing visible.
    const { data: key, error: keyError } = await teacher
      .from("media_assets")
      .select("object_key");

    expect(keyError).not.toBeNull();
    expect(key).toBeNull();
  });
});

// Everything in this block is the point of migration
// 20261004221034_media_authenticated_write_revoked. Until it, `authenticated` inherited
// table-level INSERT/UPDATE/DELETE on both media tables from Phase 01, and the Phase 01
// `*_write_staff` policies were `for all` -- which covers DELETE. So a signed-in teacher could
// issue any of these through PostgREST with no application code in the path, and a DELETE
// cascaded to the segment and nulled the item link, leaving an R2 object that nothing in this
// repository can find again.
//
// Every assertion is an *error*, never zero rows. That distinction is the whole difference
// between the two mechanisms: a row policy that fails to match filters the write to nothing,
// while a missing grant refuses the request before RLS is consulted at all. Asserting "zero
// rows affected" would have passed against a policy-only fix that left the delete reachable in
// effect and reported nothing, so the error object is what is checked.
describe.skipIf(!RUN)("RLS: authenticated cannot write media", () => {
  it("refuses a teacher DELETE on media_assets, and the row survives", async () => {
    const teacher = await signInAs(`media-rls-t-${stamp}@example.com`, PASSWORD);

    const { data, error } = await teacher.from("media_assets").delete().eq("id", ids.writeAsset);

    const denied = JSON.stringify(error);
    expect(error).not.toBeNull();
    expect(denied).toContain("permission denied");
    expect(denied).toContain("media_assets");
    expect(data).toBeNull();

    // The error is the claim; this is the consequence. Read back through the service role,
    // because the whole point is that the teacher cannot check it themselves.
    const { data: survivors, error: readError } = await admin
      .from("media_assets")
      .select("id, upload_state")
      .eq("id", ids.writeAsset);

    expect(readError).toBeNull();
    expect(survivors).toHaveLength(1);
    expect(survivors![0].upload_state).toBe("ready");

    // And the segment the cascade would have taken with it. `media_segments.media_asset_id` is
    // `on delete cascade` and `exercise_items.media_segment_id` is `on delete set null`, so a
    // delete that landed here would remove the last reference to an R2 object.
    const { data: segments } = await admin
      .from("media_segments")
      .select("id, media_asset_id")
      .eq("id", ids.writeSegment);

    expect(segments).toHaveLength(1);

    const { data: linkedItem } = await admin
      .from("exercise_items")
      .select("media_segment_id")
      .eq("id", ids.writeItem);

    expect(linkedItem![0].media_segment_id).toBe(ids.writeSegment);
  });

  it("refuses a teacher UPDATE of object_key, and the key is unchanged", async () => {
    const teacher = await signInAs(`media-rls-t-${stamp}@example.com`, PASSWORD);
    const original = mintedKeys.get(ids.writeAsset);

    expect(original).toBeTruthy();

    const { data, error } = await teacher
      .from("media_assets")
      .update({ object_key: objectKeyFor("hijacked") })
      .eq("id", ids.writeAsset);

    const denied = JSON.stringify(error);
    expect(error).not.toBeNull();
    expect(denied).toContain("permission denied");
    expect(data).toBeNull();

    // Why this column specifically: `object_key` is what the server later presigns a GET from.
    // A row that pointed at a different object would serve that object's bytes to every student
    // entitled to the recording, and nothing downstream compares the key against the id.
    const { data: stored } = await admin
      .from("media_assets")
      .select("object_key")
      .eq("id", ids.writeAsset)
      .single();

    expect(stored!.object_key).toBe(original);
  });

  it("refuses a teacher INSERT of a ready asset, and writes no row", async () => {
    const teacher = await signInAs(`media-rls-t-${stamp}@example.com`, PASSWORD);
    const objectKey = objectKeyFor("forged");

    const { data, error } = await teacher.from("media_assets").insert({
      provider: "r2",
      object_key: objectKey,
      mime_type: "audio/mpeg",
      duration_ms: 1000,
      size_bytes: 2048,
      // `ready` is the load-bearing part of the value: a forged `ready` row is one the student
      // read policy admits and the server will presign, for an object the server never minted
      // and never HEAD-confirmed.
      upload_state: "ready",
      created_by: ids.teacher,
    });

    const denied = JSON.stringify(error);
    expect(error).not.toBeNull();
    expect(denied).toContain("permission denied");
    expect(data).toBeNull();

    const { count } = await admin
      .from("media_assets")
      .select("id", { count: "exact", head: true })
      .eq("object_key", objectKey);

    expect(count).toBe(0);
  });

  // The revocation covers media_segments on the same terms, and nothing above would notice if it
  // did not: an orphan segment is invisible to the RLS read policies only while nothing points at
  // it, so the table's own privileges are asserted here rather than inferred.
  it("refuses a teacher INSERT and DELETE on media_segments", async () => {
    const teacher = await signInAs(`media-rls-t-${stamp}@example.com`, PASSWORD);

    const inserted = await teacher
      .from("media_segments")
      .insert({ media_asset_id: ids.writeAsset, start_ms: 0, end_ms: 500, position: 9 })
      .select("id");

    expect(JSON.stringify(inserted.error)).toContain("permission denied");
    expect(inserted.data).toBeNull();

    const deleted = await teacher.from("media_segments").delete().eq("id", ids.writeSegment);

    expect(JSON.stringify(deleted.error)).toContain("permission denied");
    expect(deleted.data).toBeNull();

    const { data: segments } = await admin
      .from("media_segments")
      .select("id, media_asset_id, start_ms, end_ms")
      .eq("id", ids.writeSegment);

    expect(segments).toHaveLength(1);
    expect(segments![0].start_ms).toBe(0);
    expect(segments![0].end_ms).toBe(1000);

    // The refused INSERT must not have left a second segment behind. Counted rather than
    // spot-checked on one id, because the insert never returned the id it would have used.
    const { count } = await admin
      .from("media_segments")
      .select("id", { count: "exact", head: true })
      .eq("media_asset_id", ids.writeAsset);

    expect(count).toBe(1);
  });

  // The no-regression half of the revocation. A grant change is a blunt instrument and the
  // failure it causes is a player that stops working rather than a request that is refused, so
  // "the reads still work" is asserted rather than assumed -- including for the very row the
  // denied DELETE above targeted, which must be both still present and still invisible to a
  // student.
  it("a student still gets zero rows for a draft asset, and staff still read it", async () => {
    const student = await signInAs(`media-rls-s-${stamp}@example.com`, PASSWORD);

    const { data, error } = await student
      .from("media_assets")
      .select("id, mime_type")
      .eq("id", ids.writeAsset);

    // Filtered, not refused: an error here would mean the grant changed rather than the policy,
    // and `findVisibleAsset` reports that as an outage -- a working recording described as
    // missing (spec section 9).
    expect(error).toBeNull();
    expect(data).toHaveLength(0);

    const teacher = await signInAs(`media-rls-t-${stamp}@example.com`, PASSWORD);

    const staff = await teacher
      .from("media_assets")
      .select("id, mime_type")
      .eq("id", ids.writeAsset);

    expect(staff.error).toBeNull();
    expect(staff.data).toHaveLength(1);

    // The two-column grant on media_segments exists so the exists() inside
    // media_assets_select_published can resolve at all; a revoke that took it with it would
    // break every student read rather than any single assertion.
    const segments = await student
      .from("media_segments")
      .select("id, media_asset_id")
      .eq("id", ids.publishedSegment);

    expect(segments.error).toBeNull();
    expect(segments.data).toHaveLength(1);
  });
});

// spec section 12's integration row claims these two proofs. Until now they existed only against
// the in-memory fake in actions.test.ts, which documents that it does not simulate CHECK
// constraints -- so `media_assets_upload_state_check` and `media_segments_end_after_start` were
// enforced by Postgres and verified by nothing. A constraint nothing exercises is a constraint
// that can be dropped without any test going red.
describe.skipIf(!RUN)("constraints on the media tables", () => {
  it("refuses an upload_state outside the closed set", async () => {
    const objectKey = objectKeyFor("bad-state");

    const { data, error } = await admin.from("media_assets").insert({
      object_key: objectKey,
      mime_type: "audio/mpeg",
      upload_state: "uploading",
      duration_ms: 1000,
    });

    // Named, not merely non-null: a future state added without widening the CHECK and without
    // widening the TypeScript union would surface here by name rather than as a generic failure.
    const refused = JSON.stringify(error);
    expect(error).not.toBeNull();
    expect(refused).toContain("media_assets_upload_state_check");
    expect(data).toBeNull();

    const { count } = await admin
      .from("media_assets")
      .select("id", { count: "exact", head: true })
      .eq("object_key", objectKey);

    expect(count).toBe(0);
  });

  it("refuses a segment whose end is not after its start", async () => {
    // Both equal and reversed, because `end_ms > start_ms` excludes each for a different reason
    // and a zero-length segment is the one a hand-written bound produces most often.
    for (const [startMs, endMs] of [
      [500, 500],
      [900, 100],
    ]) {
      const { data, error } = await admin
        .from("media_segments")
        .insert({ media_asset_id: ids.boundsAsset, start_ms: startMs, end_ms: endMs });

      expect(JSON.stringify(error)).toContain("media_segments_end_after_start");
      expect(data).toBeNull();
    }

    const { count } = await admin
      .from("media_segments")
      .select("id", { count: "exact", head: true })
      .eq("media_asset_id", ids.boundsAsset);

    expect(count).toBe(0);
  });

  // The out-of-range half, through the action rather than through `register.ts`, so the Zod parse
  // and the rule are proved together the way a teacher meets them. `requireRole` is stubbed at the
  // top of this file; everything below it is real, including the database.
  it("attachMediaToItem refuses bounds past the end of the recording, and writes no segment", async () => {
    const refused = await attachMediaToItem({
      mediaAssetId: ids.boundsAsset,
      exerciseItemId: ids.boundsItem,
      startMs: 0,
      endMs: 5000,
    });

    // The asset is 1000 ms long, so 5000 ms would play 4 seconds of nothing if it were accepted.
    expect(refused.ok).toBe(false);
    expect(refused.ok === false && refused.error).toMatch(/past the end of the recording/i);

    // spec section 4.1: a rejected request leaves nothing behind. The segment insert happens
    // after every check, so a rule that ran late would still be visible here.
    const { count } = await admin
      .from("media_segments")
      .select("id", { count: "exact", head: true })
      .eq("media_asset_id", ids.boundsAsset);

    expect(count).toBe(0);

    const { data: item } = await admin
      .from("exercise_items")
      .select("media_segment_id")
      .eq("id", ids.boundsItem);

    expect(item![0].media_segment_id).toBeNull();

    // The control, so the refusal above is the bounds rule answering rather than the action
    // refusing everything: the same asset and item with an in-range end_ms does attach.
    const accepted = await attachMediaToItem({
      mediaAssetId: ids.boundsAsset,
      exerciseItemId: ids.attachedItem,
      startMs: 0,
      endMs: 1000,
    });

    expect(accepted.ok).toBe(true);

    const { data: linkedItem } = await admin
      .from("exercise_items")
      .select("media_segment_id")
      .eq("id", ids.attachedItem);

    expect(linkedItem![0].media_segment_id).toBe(accepted.ok === true ? accepted.segmentId : null);
  });
});

describe.skipIf(!RUN)("RLS: anonymous media read", () => {
  // `anon` holds no SELECT grant on media_assets at all, so the request is refused by the
  // GRANT rather than filtered to zero rows by RLS. Denied is the stronger outcome, and the
  // sibling suite already asserts it for this table.
  it("anon can read nothing", async () => {
    const { data, error } = await anon.from("media_assets").select("id");

    expect(error).not.toBeNull();
    expect(data).toBeNull();
  });
});

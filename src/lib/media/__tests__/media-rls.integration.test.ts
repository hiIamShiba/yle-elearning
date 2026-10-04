import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/database.types";

/**
 * RLS integration tests for the Phase 02 student read policies on the media tables.
 *
 * Fixtures are written with the service role; every assertion runs as `anon` or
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

const RUN = process.env.RUN_INTEGRATION === "1";
const stamp = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
const PASSWORD = "integration-password-1";

let admin: SupabaseClient<Database>;
let anon: SupabaseClient<Database>;

const ids = {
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
  publishedAsset: "",
  pendingAsset: "",
  draftAsset: "",
  revokedAsset: "",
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

  const { data: asset, error: assetError } = await admin
    .from("media_assets")
    .insert({
      object_key: objectKeyFor(opts.label),
      mime_type: "audio/mpeg",
      upload_state: opts.uploadState,
      // A pending row is a sign that never completed, so its real duration and size are
      // still unknown. See notes/future-work.md on reaping these.
      duration_ms: ready ? 1000 : null,
      size_bytes: ready ? 2048 : null,
    })
    .select("id")
    .single();
  if (assetError) throw assetError;

  const { data: segment, error: segmentError } = await admin
    .from("media_segments")
    .insert({ media_asset_id: asset!.id, start_ms: 0, end_ms: 1000, position: 1 })
    .select("id")
    .single();
  if (segmentError) throw segmentError;

  const { error: linkError } = await admin
    .from("exercise_items")
    .update({ media_segment_id: segment!.id })
    .eq("id", opts.itemId);
  if (linkError) throw linkError;

  return { assetId: asset!.id, segmentId: segment!.id };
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

  const { data: skill } = await admin
    .from("skills")
    .upsert({ code: `MEDIA-RLS-${stamp}`, name: "Media RLS fixture" }, { onConflict: "code" })
    .select("id")
    .single();
  ids.skill = skill!.id;

  // Publication is the only thing separating the two exercises, so both must exist for the
  // draft assertion to mean anything.
  const { data: published } = await admin
    .from("exercises")
    .insert({
      skill_id: ids.skill,
      slug: `media-rls-published-${stamp}`,
      title: "Published",
      exercise_type: "dictation",
      is_published: true,
    })
    .select("id")
    .single();
  ids.publishedExercise = published!.id;

  const { data: draft } = await admin
    .from("exercises")
    .insert({
      skill_id: ids.skill,
      slug: `media-rls-draft-${stamp}`,
      title: "Draft",
      exercise_type: "dictation",
      is_published: false,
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
      skill_id: ids.skill,
      slug: `media-rls-revoked-${stamp}`,
      title: "Revocable",
      exercise_type: "dictation",
      is_published: true,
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

  for (const id of [ids.publishedAsset, ids.pendingAsset, ids.draftAsset, ids.revokedAsset]) {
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

    // The *_staff policy is untouched by the grant change, so a teacher still reads the draft
    // row -- through the columns the grant leaves the role.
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

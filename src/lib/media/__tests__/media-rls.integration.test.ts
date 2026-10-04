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
  publishedItem: "",
  pendingItem: "",
  draftItem: "",
  publishedAsset: "",
  pendingAsset: "",
  draftAsset: "",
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
 */
async function attachAsset(opts: {
  label: string;
  uploadState: "pending" | "ready";
  itemId: string;
}): Promise<string> {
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

  return asset!.id;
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

  ids.publishedAsset = await attachAsset({
    label: "ready",
    uploadState: "ready",
    itemId: ids.publishedItem,
  });
  ids.pendingAsset = await attachAsset({
    label: "pending",
    uploadState: "pending",
    itemId: ids.pendingItem,
  });
  ids.draftAsset = await attachAsset({
    label: "draft",
    uploadState: "ready",
    itemId: ids.draftItem,
  });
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
  if (ids.skill) await admin.from("skills").delete().eq("id", ids.skill);

  for (const id of [ids.publishedAsset, ids.pendingAsset, ids.draftAsset]) {
    if (id) await admin.from("media_assets").delete().eq("id", id);
  }
}, 60_000);

describe.skipIf(!RUN)("RLS: student media read", () => {
  it("sees a published asset row", async () => {
    const student = await signInAs(`media-rls-s-${stamp}@example.com`, PASSWORD);

    const { data, error } = await student
      .from("media_assets")
      .select("id, mime_type")
      .eq("id", ids.publishedAsset);

    expect(error).toBeNull();
    expect(data).toHaveLength(1);
    expect(data![0].mime_type).toBe("audio/mpeg");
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
});

describe.skipIf(!RUN)("RLS: staff media read", () => {
  it("reads a draft asset and its object key", async () => {
    const teacher = await signInAs(`media-rls-t-${stamp}@example.com`, PASSWORD);

    // The *_staff policies are untouched by the grant change, so a teacher still reads the
    // draft row -- through the columns the grant leaves them.
    const { data, error } = await teacher
      .from("media_assets")
      .select("id, mime_type")
      .eq("id", ids.draftAsset);

    expect(error).toBeNull();
    expect(data).toHaveLength(1);

    // object_key stays unreadable for `authenticated` as a role, teacher included: a column
    // grant cannot be narrowed per user. Staff reach it the way playback does, through the
    // service role, once the row is already proven visible.
    const { data: asService, error: serviceError } = await admin
      .from("media_assets")
      .select("object_key")
      .eq("id", ids.draftAsset)
      .single();

    expect(serviceError).toBeNull();
    expect(asService!.object_key).toContain("draft");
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
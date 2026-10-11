import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/database.types";

/**
 * Schema tests for the `exercises` provenance columns and the exercise uniqueness key.
 *
 * These assert against a real database, so they run under `pnpm test:integration` and are
 * excluded from `pnpm test` by the unit config. That exclusion is why the brief's first draft
 * mattered: a schema test written *after* the migration is applied passes on its first run and
 * proves nothing about whether it would have caught the migration being wrong.
 *
 * Everything here runs through the service role on purpose, and that is safe for this suite
 * specifically. RLS is not what is under test -- the columns, their default and their CHECK are --
 * and every other integration suite in this repository asserts as `anon` or `authenticated`
 * because a policy proved through `service_role` proves nothing. This file is the exception with
 * the opposite reason: it never reaches for RLS at all.
 *
 * Fixtures are created per test and deleted in `afterAll`, exercising rows first because
 * `exercises` hangs off `skills` with ON DELETE RESTRICT and cannot cascade from a course.
 */

const RUN = process.env.RUN_INTEGRATION === "1";
const stamp = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

let admin: SupabaseClient<Database>;
let skillId: string;

/** Ids created by the suite, deleted in `afterAll` in reverse creation order. */
const createdExerciseIds: string[] = [];

/** One skill for the whole file; it is the only fixture every test shares. */
async function createSkill(code: string): Promise<string> {
  const { data, error } = await admin
    .from("skills")
    .upsert({ code, name: "Schema fixture" }, { onConflict: "code" })
    .select("id")
    .single();
  if (error || !data) throw error ?? new Error("no skill returned");
  return data.id;
}

/**
 * Inserts one exercise and records it for cleanup.
 *
 * Deliberately does not assert on the result: the tests that expect a refusal need to read the
 * error themselves, and a helper that threw would hide the message they assert on.
 */
async function insertExercise(input: {
  skillId: string;
  slug: string;
  exerciseType: string;
  permissionStatus?: string;
  sourceProvider?: string;
  sourceUrl?: string | null;
}): Promise<{ data: { id: string; permission_status: string } | null; error: unknown }> {
  const result = await admin
    .from("exercises")
    .insert({
      skill_id: input.skillId,
      slug: input.slug,
      title: "Schema fixture exercise",
      exercise_type: input.exerciseType,
      ...(input.permissionStatus === undefined
        ? {}
        : { permission_status: input.permissionStatus }),
      ...(input.sourceProvider === undefined ? {} : { source_provider: input.sourceProvider }),
      ...(input.sourceUrl === undefined ? {} : { source_url: input.sourceUrl }),
    })
    .select("id, permission_status")
    .single();

  if (result.data) createdExerciseIds.push(result.data.id);
  return result as { data: { id: string; permission_status: string } | null; error: unknown };
}

beforeAll(async () => {
  if (!RUN) return;
  admin = getSupabaseAdminClient();
  skillId = await createSkill(`SCHEMA-${stamp}`);
}, 60_000);

afterAll(async () => {
  if (!RUN || !admin) return;

  // Reverse order, so a later-created exercise is removed before anything it depends on.
  for (const id of [...createdExerciseIds].reverse()) {
    await admin.from("exercises").delete().eq("id", id);
  }
  if (skillId) await admin.from("skills").delete().eq("id", skillId);
}, 60_000);

describe.skipIf(!RUN)("exercises provenance", () => {
  it("defaults permission_status to unknown rather than owned", async () => {
    const result = await insertExercise({
      skillId,
      slug: `default-${stamp}`,
      exerciseType: "dictation",
    });

    expect(result.error).toBeNull();
    // The whole reason this column defaults to `unknown`: an exercise nobody has recorded
    // provenance for must not be treated as cleared of rights.
    expect(result.data?.permission_status).toBe("unknown");
  });

  it("records source_provider and source_url when supplied", async () => {
    const result = await insertExercise({
      skillId,
      slug: `provenance-${stamp}`,
      exerciseType: "dictation",
      sourceProvider: "original",
      sourceUrl: "https://example.invalid/source",
      permissionStatus: "owned",
    });

    expect(result.error).toBeNull();
    expect(result.data?.permission_status).toBe("owned");

    const { data } = await admin
      .from("exercises")
      .select("source_provider, source_url")
      .eq("id", result.data!.id)
      .single();

    expect(data).toEqual({ source_provider: "original", source_url: "https://example.invalid/source" });
  });

  it("refuses a permission_status outside the allowed set", async () => {
    const result = await insertExercise({
      skillId,
      slug: `bad-status-${stamp}`,
      exerciseType: "dictation",
      permissionStatus: "cleared-by-vibes",
    });

    // Asserting on the constraint name, not merely on a failure, is what makes this test RED
    // before the migration exists. Without the column the insert also fails, but with
    // "permission_status does not exist" -- which says nothing about the CHECK.
    expect(result.data).toBeNull();
    expect((result.error as { message?: string } | null)?.message).toContain(
      "exercises_permission_status_check",
    );
  });
});

describe.skipIf(!RUN)("exercises uniqueness", () => {
  it("allows two exercises with the same slug under one skill when their types differ", async () => {
    const first = await insertExercise({
      skillId,
      slug: `shared-${stamp}`,
      exerciseType: "dictation",
    });
    expect(first.error).toBeNull();

    // The point of the migration. Under `exercises_skill_slug_key` this second insert was
    // refused, which made a second Dictation under LISTENING impossible to author at all.
    const second = await insertExercise({
      skillId,
      slug: `shared-${stamp}`,
      exerciseType: "cloze",
    });
    expect(second.error).toBeNull();
    // Two distinct rows, not one silently rewritten. Asserting on `createdExerciseIds.length`
    // would have counted every earlier test's fixtures too, so it says nothing about this one.
    expect(second.data!.id).not.toBe(first.data!.id);
  });

  it("still refuses a duplicate (skill_id, slug, exercise_type)", async () => {
    const first = await insertExercise({
      skillId,
      slug: `dupe-${stamp}`,
      exerciseType: "dictation",
    });
    expect(first.error).toBeNull();

    const second = await insertExercise({
      skillId,
      slug: `dupe-${stamp}`,
      exerciseType: "dictation",
    });

    // Widening the unique key must not have weakened it. This test went RED before the
    // migration, so it is a driver rather than a regression guard, but not for the reason an
    // earlier draft of this comment claimed. Two things make it fail pre-migration, and both
    // are about this specific test: `insertExercise` selects `permission_status` (line 72), so
    // the insert itself fails; and the assertion below names `exercises_skill_slug_type_key`,
    // which the old constraint could never produce in an error message.
    expect(second.data).toBeNull();
    expect((second.error as { message?: string } | null)?.message).toContain(
      "exercises_skill_slug_type_key",
    );
  });
});

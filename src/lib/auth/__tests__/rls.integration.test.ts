import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/database.types";

/**
 * RLS integration tests.
 *
 * Fixtures are written with the service role; every assertion runs as `anon` or
 * `authenticated`. Asserting through the service role would pass no matter how broken
 * the policies are, because service_role bypasses RLS. See AGENTS.md section 6.
 *
 * Runs against whichever project the environment points at, so the same suite covers
 * the local stack and the hosted project.
 */

const RUN = process.env.RUN_INTEGRATION === "1";
const stamp = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

let admin: SupabaseClient<Database>;
let anon: SupabaseClient<Database>;

const ids = {
  studentA: "",
  studentB: "",
  teacher: "",
  publishedCourse: "",
  draftCourse: "",
  skill: "",
  exercise: "",
  item: "",
  attemptA: "",
  attemptB: "",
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

const PASSWORD = "integration-password-1";

beforeAll(async () => {
  if (!RUN) return;

  admin = getSupabaseAdminClient();

  anon = createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );

  ids.studentA = await createUser(`rls-a-${stamp}@example.com`, PASSWORD);
  ids.studentB = await createUser(`rls-b-${stamp}@example.com`, PASSWORD);
  ids.teacher = await createUser(`rls-t-${stamp}@example.com`, PASSWORD);

  // Roles are never assignable through the UI, so promotion here is an operator act.
  await admin.from("profiles").update({ role: "teacher" }).eq("id", ids.teacher);

  const { data: skill } = await admin
    .from("skills")
    .upsert({ code: `RLS-${stamp}`, name: "RLS fixture" }, { onConflict: "code" })
    .select("id")
    .single();
  ids.skill = skill!.id;

  const { data: published } = await admin
    .from("courses")
    .insert({ slug: `rls-published-${stamp}`, name: "Published", is_published: true })
    .select("id")
    .single();
  ids.publishedCourse = published!.id;

  const { data: draft } = await admin
    .from("courses")
    .insert({ slug: `rls-draft-${stamp}`, name: "Draft", is_published: false })
    .select("id")
    .single();
  ids.draftCourse = draft!.id;

  const { data: linkRes } = await admin
    .from("course_skills")
    .insert({ course_id: ids.publishedCourse, skill_id: ids.skill })
    .select("course_id")
    .single();
  void linkRes;

  await admin.from("teacher_courses").insert({ teacher_id: ids.teacher, course_id: ids.publishedCourse });
  await admin.from("enrollments").insert({ user_id: ids.studentA, course_id: ids.publishedCourse, status: "active" });

  const { data: exercise } = await admin
    .from("exercises")
    .insert({
      course_id: ids.publishedCourse,
      skill_id: skill!.id,
      slug: `rls-${stamp}`,
      title: "RLS fixture exercise",
      created_by: ids.teacher,
      exercise_type: "dictation",
      is_published: false,
    })
    .select("id")
    .single();
  ids.exercise = exercise!.id;

  const { data: item } = await admin
    .from("exercise_items")
    .insert({ exercise_id: ids.exercise, position: 1, content: { text: "fixture" } })
    .select("id")
    .single();
  ids.item = item!.id;

  await admin.from("answer_keys").insert({ exercise_item_id: ids.item, answer: { correct: "x" } });
  await admin.from("exercises").update({is_published: true}).eq("id", ids.exercise);

  const { data: attemptA } = await admin
    .from("attempts")
    .insert({ user_id: ids.studentA, exercise_id: ids.exercise, course_id: ids.publishedCourse })
    .select("id")
    .single();
  ids.attemptA = attemptA!.id;

  const { data: attemptB } = await admin
    .from("attempts")
    .insert({ user_id: ids.studentB, exercise_id: ids.exercise, course_id: ids.publishedCourse })
    .select("id")
    .single();
  ids.attemptB = attemptB!.id;

  await admin.from("attempt_answers").insert({
    attempt_id: ids.attemptA,
    exercise_item_id: ids.item,
    response: { text: "a" },
  });
}, 60_000);

afterAll(async () => {
  if (!RUN || !admin) return;

  // Deleting the auth users cascades to profiles, attempts, and answers.
  for (const id of [ids.studentA, ids.studentB, ids.teacher]) {
    if (id) await admin.auth.admin.deleteUser(id);
  }

  // Order matters. Exercises hang off skills with ON DELETE RESTRICT and do not
  // cascade from courses, so they have to go explicitly. Deleting the exercise then
  // cascades to its items and their answer keys.
  if (ids.exercise) await admin.from("exercises").delete().eq("id", ids.exercise);
  if (ids.skill) await admin.from("skills").delete().eq("id", ids.skill);
  if (ids.draftCourse) await admin.from("courses").delete().eq("id", ids.draftCourse);
  if (ids.publishedCourse) await admin.from("courses").delete().eq("id", ids.publishedCourse);
}, 60_000);

describe.skipIf(!RUN)("RLS: anonymous access", () => {
  it("is denied courses and catalog tables outright", async () => {
    const { data, error } = await anon.from("courses").select("id").eq("id", ids.publishedCourse);
    expect(error).not.toBeNull();
    expect(data).toBeNull();

    const draftRes = await anon.from("courses").select("id").eq("id", ids.draftCourse);
    expect(draftRes.error).not.toBeNull();
    expect(draftRes.data).toBeNull();
  });

  // `anon` holds no SELECT grant on the tables below, so the request is refused by
  // the GRANT rather than filtered to zero rows by RLS. Denied is the stronger
  // outcome, so these assert the error instead of an empty array.
  it("is denied profiles outright", async () => {
    const { data, error } = await anon.from("profiles").select("id");
    expect(error).not.toBeNull();
    expect(data).toBeNull();
  });

  it("is denied answer keys outright", async () => {
    const { data, error } = await anon.from("answer_keys").select("id");
    expect(error).not.toBeNull();
    expect(data).toBeNull();
  });

  it("is denied attempts outright", async () => {
    const { data, error } = await anon.from("attempts").select("id");
    expect(error).not.toBeNull();
    expect(data).toBeNull();
  });

  it("is denied media assets outright", async () => {
    const { data, error } = await anon.from("media_assets").select("id");
    expect(error).not.toBeNull();
    expect(data).toBeNull();
  });
});

describe.skipIf(!RUN)("RLS: authenticated student", () => {
  it("reads only their own profile", async () => {
    const student = await signInAs(`rls-a-${stamp}@example.com`, PASSWORD);

    const own = await student.from("profiles").select("id").eq("id", ids.studentA);
    expect(own.data).toHaveLength(1);

    const other = await student.from("profiles").select("id").eq("id", ids.studentB);
    expect(other.data).toHaveLength(0);
  });

  it("reads their own attempts but not another student's", async () => {
    const student = await signInAs(`rls-a-${stamp}@example.com`, PASSWORD);

    const own = await student.from("attempts").select("id").eq("id", ids.attemptA);
    expect(own.data).toHaveLength(1);

    const other = await student.from("attempts").select("id").eq("id", ids.attemptB);
    expect(other.data).toHaveLength(0);
  });

  it("cannot read answer keys", async () => {
    // Returns zero rows rather than an error: `authenticated` holds the SELECT grant
    // because staff are authenticated, and RLS filters the rows.
    const student = await signInAs(`rls-a-${stamp}@example.com`, PASSWORD);
    const { data, error } = await student.from("answer_keys").select("id");
    expect(error).toBeNull();
    expect(data).toHaveLength(0);
  });

  it("cannot read an unpublished course", async () => {
    const student = await signInAs(`rls-a-${stamp}@example.com`, PASSWORD);
    const { data } = await student.from("courses").select("id").eq("id", ids.draftCourse);
    expect(data).toHaveLength(0);
  });

  it("cannot escalate their own role by updating the profile", async () => {
    const student = await signInAs(`rls-a-${stamp}@example.com`, PASSWORD);

    const { error } = await student
      .from("profiles")
      .update({ role: "admin" })
      .eq("id", ids.studentA);
    expect(error).not.toBeNull();

    const { data } = await admin.from("profiles").select("role").eq("id", ids.studentA).single();
    expect(data!.role).toBe("student");
  });

  it("cannot award themselves a score", async () => {
    const student = await signInAs(`rls-a-${stamp}@example.com`, PASSWORD);

    const { error } = await student
      .from("attempts")
      .update({ score: 100, max_score: 100 })
      .eq("id", ids.attemptA);
    expect(error).not.toBeNull();

    const { data } = await admin.from("attempts").select("score").eq("id", ids.attemptA).single();
    expect(data!.score).toBeNull();
  });

  it("cannot mark their own answer correct", async () => {
    const student = await signInAs(`rls-a-${stamp}@example.com`, PASSWORD);
    const { error } = await student
      .from("attempt_answers")
      .update({ is_correct: true, score: 10 })
      .eq("attempt_id", ids.attemptA);
    expect(error).not.toBeNull();
  });

  it("cannot create a course", async () => {
    const student = await signInAs(`rls-a-${stamp}@example.com`, PASSWORD);
    const { error } = await student
      .from("courses")
      .insert({ slug: `rls-forged-${stamp}`, name: "Forged" });
    expect(error).not.toBeNull();
  });

  // There is deliberately no "cannot read media assets" assertion here. This suite creates no
  // media fixtures, so a student select would return zero rows whatever the policy said, and
  // Phase 02 gave students a real read on ready assets attached to published exercises -- the
  // negation of which is a policy contract this suite has no fixture to test. That contract
  // lives in src/lib/media/__tests__/media-rls.integration.test.ts.
});

describe.skipIf(!RUN)("RLS: teacher", () => {
  it("reads answer keys", async () => {
    const teacher = await signInAs(`rls-t-${stamp}@example.com`, PASSWORD);
    const { data, error } = await teacher.from("answer_keys").select("id");
    expect(error).toBeNull();
    expect(data!.length).toBeGreaterThan(0);
  });

  it("reads assigned unpublished courses only and cannot create courses", async () => {
    const teacher = await signInAs(`rls-t-${stamp}@example.com`, PASSWORD);
    const { data: unassigned } = await teacher.from("courses").select("id").eq("id", ids.draftCourse);
    expect(unassigned).toHaveLength(0);

    const slug = `rls-teacher-${stamp}`;
    const { error } = await teacher
      .from("courses")
      .insert({ slug, name: "Teacher draft", is_published: false });
    expect(error).not.toBeNull();
  });

  it("cannot delete a course", async () => {
    const teacher = await signInAs(`rls-t-${stamp}@example.com`, PASSWORD);

    // RLS filters which rows a DELETE may touch; it does not raise an error. A denied
    // delete therefore succeeds with zero rows affected, so assert on the count and
    // then confirm the row survived rather than trusting the absence of an error.
    const { error, count } = await teacher
      .from("courses")
      .delete({ count: "exact" })
      .eq("id", ids.draftCourse);

    expect(error).toBeNull();
    expect(count).toBe(0);

    const { data } = await admin
      .from("courses")
      .select("id")
      .eq("id", ids.draftCourse)
      .maybeSingle();
    expect(data).not.toBeNull();
  });
});

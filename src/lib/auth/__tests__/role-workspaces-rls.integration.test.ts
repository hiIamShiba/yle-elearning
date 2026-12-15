import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getPublicEnv } from "@/lib/env";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/database.types";

/**
 * Role Workspaces & Course-Scoped RLS Integration Tests.
 *
 * All fixtures are created with service_role; every permission check is executed
 * as real `anon` or signed-in `authenticated` Supabase clients.
 */

const RUN = process.env.RUN_INTEGRATION === "1";
const stamp = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
const password = "rw-integration-password-1";

let db: SupabaseClient<Database>;
let anon: SupabaseClient<Database>;
let adminUser: SupabaseClient<Database>;
let teacherA1: SupabaseClient<Database>;
let teacherA2: SupabaseClient<Database>;
let teacherB: SupabaseClient<Database>;
let studentA: SupabaseClient<Database>;
let studentB: SupabaseClient<Database>;
let studentUnenrolled: SupabaseClient<Database>;

const ids = {
  admin: "",
  teacherA1: "",
  teacherA2: "",
  teacherB: "",
  studentA: "",
  studentB: "",
  studentUnenrolled: "",
  courseA: "",
  courseB: "",
  skillReading: "",
  createdSkill: false,
  exA: "",
  partA: "",
  itemA: "",
  exB: "",
  itemB: "",
  groupA: "",
  assignmentA: "",
  attemptAssigned: "",
  attemptIndependent: "",
  reportA: "",
};

const userIdsToDelete: string[] = [];

async function provisionSignedIn(role: "admin" | "teacher" | "student", label: string) {
  const email = `rw-${label}-${stamp}@example.com`;
  const created = await db.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error || !created.data.user) throw created.error ?? new Error("User creation failed.");
  const uid = created.data.user.id;
  userIdsToDelete.push(uid);

  if (role !== "student") {
    const upd = await db.from("profiles").update({ role }).eq("id", uid);
    if (upd.error) throw upd.error;
  }

  const env = getPublicEnv();
  const client = createClient<Database>(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const signedIn = await client.auth.signInWithPassword({ email, password });
  if (signedIn.error) throw signedIn.error;
  return { id: uid, email, client };
}

beforeAll(async () => {
  if (!RUN) return;
  db = getSupabaseAdminClient();
  const env = getPublicEnv();
  anon = createClient<Database>(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const [adm, t1, t2, tb, sa, sb, su] = await Promise.all([
    provisionSignedIn("admin", "admin"),
    provisionSignedIn("teacher", "ta1"),
    provisionSignedIn("teacher", "ta2"),
    provisionSignedIn("teacher", "tb"),
    provisionSignedIn("student", "sa"),
    provisionSignedIn("student", "sb"),
    provisionSignedIn("student", "su"),
  ]);

  ids.admin = adm.id;
  adminUser = adm.client;
  ids.teacherA1 = t1.id;
  teacherA1 = t1.client;
  ids.teacherA2 = t2.id;
  teacherA2 = t2.client;
  ids.teacherB = tb.id;
  teacherB = tb.client;
  ids.studentA = sa.id;
  studentA = sa.client;
  ids.studentB = sb.id;
  studentB = sb.client;
  ids.studentUnenrolled = su.id;
  studentUnenrolled = su.client;

  const existingSkill = await db.from("skills").select("id").eq("code", "READING").maybeSingle();
  if (existingSkill.data) {
    ids.skillReading = existingSkill.data.id;
  } else {
    const insertedSkill = await db.from("skills").insert({ code: "READING", name: "Reading" }).select("id").single();
    if (insertedSkill.error) throw insertedSkill.error;
    ids.skillReading = insertedSkill.data.id;
    ids.createdSkill = true;
  }

  const [cA, cB] = await Promise.all([
    db.from("courses").insert({ slug: `rw-course-a-${stamp}`, name: "RW Course A", is_published: true }).select("id").single(),
    db.from("courses").insert({ slug: `rw-course-b-${stamp}`, name: "RW Course B", is_published: true }).select("id").single(),
  ]);
  if (cA.error || cB.error) throw cA.error ?? cB.error;
  ids.courseA = cA.data.id;
  ids.courseB = cB.data.id;

  // Both courses share the READING skill!
  await db.from("course_skills").insert([
    { course_id: ids.courseA, skill_id: ids.skillReading },
    { course_id: ids.courseB, skill_id: ids.skillReading },
  ]);

  await db.from("teacher_courses").insert([
    { teacher_id: ids.teacherA1, course_id: ids.courseA },
    { teacher_id: ids.teacherA2, course_id: ids.courseA },
    { teacher_id: ids.teacherB, course_id: ids.courseB },
  ]);

  await db.from("enrollments").insert([
    { user_id: ids.studentA, course_id: ids.courseA, status: "active" },
    { user_id: ids.studentB, course_id: ids.courseB, status: "active" },
  ]);

  const [exA, exB] = await Promise.all([
    db.from("exercises").insert({
      course_id: ids.courseA,
      skill_id: ids.skillReading,
      slug: `rw-ex-a-${stamp}`,
      title: "RW Reading A",
      exercise_type: "reading_test",
      permission_status: "owned",
      source_provider: "original",
      created_by: ids.teacherA1,
      is_published: false,
    }).select("id").single(),
    db.from("exercises").insert({
      course_id: ids.courseB,
      skill_id: ids.skillReading,
      slug: `rw-ex-b-${stamp}`,
      title: "RW Reading B",
      exercise_type: "reading_test",
      permission_status: "owned",
      source_provider: "original",
      created_by: ids.teacherB,
      is_published: false,
    }).select("id").single(),
  ]);
  if (exA.error || exB.error) throw exA.error ?? exB.error;
  ids.exA = exA.data.id;
  ids.exB = exB.data.id;

  const [partA, partB] = await Promise.all([
    db.from("exercise_parts").insert({ exercise_id: ids.exA, part_key: "p1", position: 1, title: "Part 1", stimulus: { kind: "none" } }).select("id").single(),
    db.from("exercise_parts").insert({ exercise_id: ids.exB, part_key: "p1", position: 1, title: "Part 1", stimulus: { kind: "none" } }).select("id").single(),
  ]);
  if (partA.error || partB.error) throw partA.error ?? partB.error;
  ids.partA = partA.data.id;

  const [itemA, itemB] = await Promise.all([
    db.from("exercise_items").insert({
      exercise_id: ids.exA,
      part_id: ids.partA,
      stable_key: "q1",
      position: 1,
      item_kind: "question",
      content: { kind: "single_choice", stem: "Q1", options: [{ id: "a", label: "A", text: "One" }, { id: "b", label: "B", text: "Two" }] },
    }).select("id").single(),
    db.from("exercise_items").insert({
      exercise_id: ids.exB,
      part_id: partB.data.id,
      stable_key: "q1",
      position: 1,
      item_kind: "question",
      content: { kind: "single_choice", stem: "Q1B", options: [{ id: "a", label: "A", text: "One" }, { id: "b", label: "B", text: "Two" }] },
    }).select("id").single(),
  ]);
  if (itemA.error || itemB.error) throw itemA.error ?? itemB.error;
  ids.itemA = itemA.data.id;
  ids.itemB = itemB.data.id;

  await db.from("answer_keys").insert([
    { exercise_item_id: ids.itemA, answer: { correctOptionId: "a" }, scoring_config: { mode: "exact_option" } },
    { exercise_item_id: ids.itemB, answer: { correctOptionId: "b" }, scoring_config: { mode: "exact_option" } },
  ]);

  await db.from("exercises").update({ is_published: true }).in("id", [ids.exA, ids.exB]);

  const groupRes = await db.from("classroom_groups").insert({
    name: `RW Group A ${stamp}`,
    teacher_id: ids.teacherA1,
    course_id: ids.courseA,
  }).select("id").single();
  if (groupRes.error) throw groupRes.error;
  ids.groupA = groupRes.data.id;

  await db.from("classroom_members").insert({ group_id: ids.groupA, student_id: ids.studentA });
  const assignRes = await db.from("classroom_assignments").insert({
    group_id: ids.groupA,
    exercise_id: ids.exA,
  }).select("id").single();
  if (assignRes.error) throw assignRes.error;
  ids.assignmentA = assignRes.data.id;

  const attAssigned = await db.from("attempts").insert({
    user_id: ids.studentA,
    exercise_id: ids.exA,
    course_id: ids.courseA,
    assignment_id: ids.assignmentA,
    submitted_at: "2026-11-28T10:00:00Z",
    score: 1,
    max_score: 1,
    is_completed: true,
    review_unlocked: true,
  }).select("id").single();
  const attIndep = await db.from("attempts").insert({
    user_id: ids.studentA,
    exercise_id: ids.exA,
    course_id: ids.courseA,
    assignment_id: null,
    submitted_at: "2026-11-28T10:05:00Z",
    score: 0,
    max_score: 1,
    is_completed: true,
    review_unlocked: true,
  }).select("id").single();
  if (attAssigned.error || attIndep.error) throw attAssigned.error ?? attIndep.error;
  ids.attemptAssigned = attAssigned.data.id;
  ids.attemptIndependent = attIndep.data.id;

  await db.from("attempt_answers").insert([
    { attempt_id: ids.attemptAssigned, exercise_item_id: ids.itemA, response: { optionId: "a" }, score: 1, is_correct: true },
    { attempt_id: ids.attemptIndependent, exercise_item_id: ids.itemA, response: { optionId: "b" }, score: 0, is_correct: false },
  ]);
}, 60_000);

afterAll(async () => {
  if (!RUN || !db) return;
  const failures: string[] = [];
  const check = (label: string, error: { message: string } | null) => {
    if (error) failures.push(`${label}: ${error.message}`);
  };

  if (ids.reportA) check("exercise_reports", (await db.from("exercise_reports").delete().eq("id", ids.reportA)).error);
  if (ids.attemptAssigned) check("attemptAssigned", (await db.from("attempts").delete().eq("id", ids.attemptAssigned)).error);
  if (ids.attemptIndependent) check("attemptIndependent", (await db.from("attempts").delete().eq("id", ids.attemptIndependent)).error);
  if (ids.assignmentA) check("classroom_assignments", (await db.from("classroom_assignments").delete().eq("id", ids.assignmentA)).error);
  if (ids.groupA) check("classroom_groups", (await db.from("classroom_groups").delete().eq("id", ids.groupA)).error);
  if (ids.exA) check("exA", (await db.from("exercises").delete().eq("id", ids.exA)).error);
  if (ids.exB) check("exB", (await db.from("exercises").delete().eq("id", ids.exB)).error);
  if (ids.courseA) check("courseA", (await db.from("courses").delete().eq("id", ids.courseA)).error);
  if (ids.courseB) check("courseB", (await db.from("courses").delete().eq("id", ids.courseB)).error);
  if (ids.createdSkill && ids.skillReading) check("skills", (await db.from("skills").delete().eq("id", ids.skillReading)).error);
  for (const uid of userIdsToDelete) {
    check(`user:${uid}`, (await db.auth.admin.deleteUser(uid)).error);
  }
  if (failures.length) {
    throw new Error(`role-workspaces-rls cleanup failed:\n${failures.join("\n")}`);
  }
}, 60_000);

describe.skipIf(!RUN)("role workspaces & course-scoped RLS", () => {
  it("denies anon select on catalog, enrollments, teacher_courses, and reports", async () => {
    for (const table of [
      "courses",
      "course_skills",
      "exercises",
      "exercise_parts",
      "exercise_items",
      "answer_keys",
      "enrollments",
      "teacher_courses",
      "exercise_reports",
    ] as const) {
      const res = await anon.from(table).select("*").limit(1);
      expect(res.error?.code).toBe("42501");
      expect(res.data).toBeNull();
    }
  });

  it("isolates courses sharing a skill and blocks unenrolled or revoked students", async () => {
    expect((await studentUnenrolled.from("courses").select("id").in("id", [ids.courseA, ids.courseB])).data).toEqual([]);
    expect((await studentUnenrolled.from("exercises").select("id").in("id", [ids.exA, ids.exB])).data).toEqual([]);
    expect((await studentUnenrolled.from("study_completions").insert({ user_id: ids.studentUnenrolled, exercise_id: ids.exA, mode: "review" })).error).not.toBeNull();

    // Student A sees only Course A & Exercise A, never Course B / Exercise B sharing READING skill.
    expect((await studentA.from("courses").select("id").in("id", [ids.courseA, ids.courseB])).data?.map((r) => r.id)).toEqual([ids.courseA]);
    expect((await studentA.from("exercises").select("id").in("id", [ids.exA, ids.exB])).data?.map((r) => r.id)).toEqual([ids.exA]);
    expect((await studentB.from("exercises").select("id").in("id", [ids.exA, ids.exB])).data?.map((r) => r.id)).toEqual([ids.exB]);

    // Revoking Student A's enrollment immediately hides Course A catalog/exercises while leaving past attempts readable.
    await db.from("enrollments").update({ status: "revoked" }).eq("user_id", ids.studentA).eq("course_id", ids.courseA);
    try {
      expect((await studentA.from("courses").select("id").eq("id", ids.courseA)).data).toEqual([]);
      expect((await studentA.from("exercises").select("id").eq("id", ids.exA)).data).toEqual([]);
      expect((await studentA.from("attempts").select("id").eq("id", ids.attemptAssigned)).data).toHaveLength(1);
      expect((await studentA.from("study_completions").insert({ user_id: ids.studentA, exercise_id: ids.exA, mode: "review" })).error).not.toBeNull();
    } finally {
      await db.from("enrollments").update({ status: "active" }).eq("user_id", ids.studentA).eq("course_id", ids.courseA);
    }
  });

  it("supports co-teaching on assigned courses while preserving created_by and isolating unassigned courses", async () => {
    await db.from("exercises").update({ is_published: false }).eq("id", ids.exA);
    try {
      // Co-teacher A2 edits title/instructions on Course A exercise; created_by remains teacherA1.
      const upd = await teacherA2.from("exercises").update({ title: "Co-taught RW Reading A" }).eq("id", ids.exA).select("id, created_by");
      expect(upd.error).toBeNull();
      expect(upd.data).toEqual([{ id: ids.exA, created_by: ids.teacherA1 }]);

      // Teacher A2 cannot overwrite created_by directly via authenticated SDK.
      const forgeAuthor = await teacherA2.from("exercises").update({ created_by: ids.teacherA2 }).eq("id", ids.exA);
      expect(forgeAuthor.error).not.toBeNull();

      // Unassigned Teacher B cannot see draft exA or read its answer key or mutate it.
      expect((await teacherB.from("exercises").select("id").eq("id", ids.exA)).data).toEqual([]);
      expect((await teacherB.from("answer_keys").select("id").eq("exercise_item_id", ids.itemA)).data).toEqual([]);
      expect((await teacherB.from("exercises").update({ title: "Hijacked" }).eq("id", ids.exA).select("id")).data).toEqual([]);

      // Teacher cannot create courses, assign teachers, or enroll students directly.
      expect((await teacherA1.from("courses").insert({ slug: `t-forged-${stamp}`, name: "Forged" })).error).not.toBeNull();
      expect((await teacherA1.from("teacher_courses").insert({ teacher_id: ids.teacherB, course_id: ids.courseA })).error).not.toBeNull();
      expect((await teacherA1.from("enrollments").insert({ user_id: ids.studentUnenrolled, course_id: ids.courseA, status: "active" })).error).not.toBeNull();
    } finally {
      await db.from("exercises").update({ is_published: true }).eq("id", ids.exA);
    }
  });

  it("delivers admin exercise reports to the target teacher without altering publication", async () => {
    const reqKey = `rw-report-${stamp}`;
    const insertRes = await adminUser
      .from("exercise_reports")
      .insert({
        exercise_id: ids.exA,
        sender_id: ids.admin,
        recipient_id: ids.teacherA1,
        reason: "Check typo in reading prompt",
        request_key: reqKey,
      })
      .select("id, status")
      .single();

    expect(insertRes.error).toBeNull();
    expect(insertRes.data?.status).toBe("open");
    ids.reportA = insertRes.data!.id;

    // Duplicate request_key rejected idempotently.
    const dupRes = await adminUser.from("exercise_reports").insert({
      exercise_id: ids.exA,
      sender_id: ids.admin,
      recipient_id: ids.teacherA1,
      reason: "Duplicate",
      request_key: reqKey,
    });
    expect(dupRes.error?.code).toBe("23505");

    // Publication remains true.
    const exCheck = await db.from("exercises").select("is_published").eq("id", ids.exA).single();
    expect(exCheck.data?.is_published).toBe(true);

    // Unrelated teacher cannot read or resolve the report.
    expect((await teacherB.from("exercise_reports").select("id").eq("id", ids.reportA)).data).toEqual([]);
    expect((await teacherB.from("exercise_reports").update({ status: "acknowledged" }).eq("id", ids.reportA).select("id")).data).toEqual([]);

    // Direct updates to timestamp columns are denied by column-level UPDATE grants (42501).
    const forgedAckTs = await teacherA1
      .from("exercise_reports")
      .update({ acknowledged_at: "2020-01-01T00:00:00Z" })
      .eq("id", ids.reportA);
    expect(forgedAckTs.error?.code).toBe("42501");

    const forgedResTs = await adminUser
      .from("exercise_reports")
      .update({ resolved_at: "2020-01-01T00:00:00Z" })
      .eq("id", ids.reportA);
    expect(forgedResTs.error?.code).toBe("42501");

    // Intended teacher acknowledges and resolves; trigger populates acknowledged_at and resolved_at.
    const ackRes = await teacherA1
      .from("exercise_reports")
      .update({ status: "acknowledged" })
      .eq("id", ids.reportA)
      .select("status, acknowledged_at, resolved_at")
      .single();
    expect(ackRes.error).toBeNull();
    expect(ackRes.data?.status).toBe("acknowledged");
    expect(ackRes.data?.acknowledged_at).toBeTruthy();
    expect(ackRes.data?.resolved_at).toBeNull();

    const resRes = await teacherA1
      .from("exercise_reports")
      .update({ status: "resolved", resolution_note: "Fixed typo." })
      .eq("id", ids.reportA)
      .select("status, acknowledged_at, resolved_at")
      .single();
    expect(resRes.error).toBeNull();
    expect(resRes.data?.status).toBe("resolved");
    expect(resRes.data?.acknowledged_at).toBeTruthy();
    expect(resRes.data?.resolved_at).toBeTruthy();
  });

  it("scopes classroom_course_results and classroom_student_attempt_detail across courses and roles", async () => {
    const teacherResults = await teacherA1.rpc("classroom_course_results", {
      p_course_id: ids.courseA,
      p_group_id: null as unknown as string,
    });
    expect(teacherResults.error).toBeNull();
    const sources = (teacherResults.data ?? []).map((r) => r.source_kind);
    expect(sources).toContain("assignment");
    expect(sources).toContain("independent");

    // Assigned teacher inspects detail; unrelated teacherB is denied.
    const detailOwn = await teacherA1.rpc("classroom_student_attempt_detail", { p_attempt_id: ids.attemptAssigned });
    expect(detailOwn.error).toBeNull();
    expect(detailOwn.data).toBeTruthy();

    const detailOther = await teacherB.rpc("classroom_student_attempt_detail", { p_attempt_id: ids.attemptAssigned });
    expect(detailOther.error).toBeNull();
    expect(detailOther.data).toBeNull();
    const resultsOther = await teacherB.rpc("classroom_course_results", {
      p_course_id: ids.courseA,
      p_group_id: null as unknown as string,
    });
    expect(resultsOther.data ?? []).toEqual([]);

    // Admin sees Course A results across courses.
    const adminResults = await adminUser.rpc("classroom_course_results", {
      p_course_id: null as unknown as string,
      p_group_id: null as unknown as string,
    });
    expect(adminResults.error).toBeNull();
    expect((adminResults.data ?? []).some((r) => r.course_id === ids.courseA)).toBe(true);
  });
});

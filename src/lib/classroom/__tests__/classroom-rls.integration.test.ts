import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/database.types";

const run = process.env.RUN_INTEGRATION === "1";
const stamp = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
const password = "integration-password-1";
let admin: SupabaseClient<Database>;
let anon: SupabaseClient<Database>;
const clients: Record<string, SupabaseClient<Database>> = {};
const ids: Record<string, string> = {};

beforeAll(async () => {
  if (!run) return;
  admin = getSupabaseAdminClient();
  const client = () => createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
  anon = client();
  for (const name of ["teacher", "otherTeacher", "student", "otherStudent", "waiting"]) {
    const email = `classroom-${name.toLowerCase()}-${stamp}@example.com`;
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (created.error || !created.data.user) throw created.error ?? new Error("missing user");
    ids[name] = created.data.user.id;
    const updated = await admin.from("profiles").update({ display_name: name, ...(name.includes("Teacher") || name === "teacher" ? { role: "teacher" } : {}) }).eq("id", ids[name]);
    if (updated.error) throw updated.error;
    clients[name] = client();
    const signed = await clients[name].auth.signInWithPassword({ email, password });
    if (signed.error) throw signed.error;
  }
  const course = await admin.from("courses").insert({ slug: `class-course-${stamp}`, name: "Classroom Course", is_published: true }).select("id").single();
  if (course.error) throw course.error;
  ids.course = course.data.id;
  const skill = await admin.from("skills").insert({ code: `CLASS-${stamp}`, name: "Classroom" }).select("id").single();
  if (skill.error) throw skill.error;
  ids.skill = skill.data.id;
  await admin.from("course_skills").insert({ course_id: ids.course, skill_id: ids.skill });
  await admin.from("teacher_courses").insert({ teacher_id: ids.teacher, course_id: ids.course });
  await admin.from("enrollments").insert([
    { user_id: ids.student, course_id: ids.course, status: "active" },
    { user_id: ids.waiting, course_id: ids.course, status: "active" },
  ]);
  const exercise = await admin.from("exercises").insert({ course_id: ids.course, skill_id: ids.skill, slug: `class-${stamp}`, title: "Classroom", exercise_type: "dictation", created_by: ids.teacher }).select("id").single();
  if (exercise.error) throw exercise.error;
  ids.exercise = exercise.data.id;
  const unapproved = await admin.from("exercises").insert({ course_id: ids.course, skill_id: ids.skill, slug: `class-unapproved-${stamp}`, title: "Unapproved", exercise_type: "dictation", created_by: ids.teacher }).select("id").single();
  if (unapproved.error) throw unapproved.error;
  ids.unapproved = unapproved.data.id;
  const item = await admin.from("exercise_items").insert({ exercise_id: ids.exercise, position: 1, content: {} }).select("id").single();
  if (item.error) throw item.error;
  ids.item = item.data.id;
  const key = await admin.from("answer_keys").insert({ exercise_item_id: ids.item, answer: { text: "answer" } });
  if (key.error) throw key.error;
  const publication = await admin.from("exercises").update({ is_published: true }).eq("id", ids.exercise);
  if (publication.error) throw publication.error;
  const group = await clients.teacher.from("classroom_groups").insert({ name: "Class", teacher_id: ids.teacher, course_id: ids.course }).select("id").single();
  if (group.error) throw group.error;
  ids.group = group.data.id;
  for (const name of ["student", "waiting"]) {
    const result = await clients.teacher.rpc("add_classroom_member", { p_group_id: ids.group, p_student_email: `classroom-${name}-${stamp}@example.com` });
    if (result.error) throw result.error;
  }
  // Fixture insertion uses the service role; assertions always use real sessions.
  const assignment = await admin.from("classroom_assignments").insert({ group_id: ids.group, exercise_id: ids.exercise }).select("id").single();
  if (assignment.error) throw assignment.error;
  ids.assignment = assignment.data.id;
  const attempts = await admin.from("attempts").insert([
    { user_id: ids.student, exercise_id: ids.exercise, course_id: ids.course, assignment_id: ids.assignment, submitted_at: "2026-01-01T00:00:00Z", score: 1, max_score: 2, is_completed: true, review_unlocked: true },
    { user_id: ids.student, exercise_id: ids.exercise, course_id: ids.course, assignment_id: ids.assignment, submitted_at: "2026-01-02T00:00:00Z", score: 2, max_score: 2, is_completed: true, review_unlocked: true },
  ]);
  if (attempts.error) throw attempts.error;
}, 60_000);

afterAll(async () => {
  if (!run || !admin) return;
  if (ids.assignment) {
    await admin.from("attempts").delete().eq("assignment_id", ids.assignment);
    await admin.from("classroom_assignments").delete().eq("id", ids.assignment);
  }
  if (ids.group) await admin.from("classroom_groups").delete().eq("id", ids.group);
  if (ids.exercise) await admin.from("exercises").delete().eq("id", ids.exercise);
  if (ids.unapproved) await admin.from("exercises").delete().eq("id", ids.unapproved);
  if (ids.skill) await admin.from("skills").delete().eq("id", ids.skill);
  if (ids.course) await admin.from("courses").delete().eq("id", ids.course);
  for (const name of ["teacher", "otherTeacher", "student", "otherStudent", "waiting"]) {
    if (ids[name]) await admin.auth.admin.deleteUser(ids[name]);
  }
}, 60_000);

describe.skipIf(!run)("classroom RLS and roster", () => {
  it("denies anonymous access and isolates nonmembers and other teachers", async () => {
    expect((await anon.from("classroom_assignments").select()).error).not.toBeNull();
    for (const name of ["otherStudent", "otherTeacher"]) {
      expect((await clients[name].from("classroom_assignments").select().eq("id", ids.assignment)).data).toEqual([]);
      expect((await clients[name].rpc("classroom_roster", { p_assignment_id: ids.assignment })).data).toEqual([]);
      expect((await clients[name].rpc("classroom_group_roster", { p_group_id: ids.group })).data).toEqual([]);
      expect((await clients[name].rpc("add_classroom_member", { p_group_id: ids.group, p_student_email: `classroom-otherstudent-${stamp}@example.com` })).error).not.toBeNull();
    }
  });
  it("lets a member see their assignment but not classmates or roster results", async () => {
    expect((await clients.student.from("classroom_assignments").select().eq("id", ids.assignment)).data).toHaveLength(1);
    const members = await clients.student.from("classroom_members").select().eq("group_id", ids.group);
    expect(members.data?.map((m) => m.student_id)).toEqual([ids.student]);
    expect((await clients.student.rpc("classroom_roster", { p_assignment_id: ids.assignment })).data).toEqual([]);
    expect((await clients.student.from("attempts").insert({ user_id: ids.student, exercise_id: ids.exercise, assignment_id: ids.assignment })).error).not.toBeNull();
  });
  it("returns each learner, including waiting learners, and only their latest score", async () => {
    const { data, error } = await clients.teacher.rpc("classroom_roster", { p_assignment_id: ids.assignment });
    expect(error).toBeNull();
    expect(data).toHaveLength(2);
    expect(data?.find((row) => row.student_id === ids.student)).toMatchObject({ display_name: "student", score: 2, max_score: 2 });
    expect(data?.find((row) => row.student_id === ids.waiting)).toMatchObject({ display_name: "waiting", score: null, submitted_at: null });
  });
  it("uses the provisioned email when a learner has no display name", async () => {
    const updated = await admin.from("profiles").update({ display_name: " " }).eq("id", ids.waiting);
    expect(updated.error).toBeNull();
    const { data, error } = await clients.teacher.rpc("classroom_group_roster", { p_group_id: ids.group });
    expect(error).toBeNull();
    expect(data?.find((row) => row.student_id === ids.waiting)?.display_name).toBe(`classroom-waiting-${stamp}@example.com`);
  });
  it("allows retirement while keeping assigned item and key immutable", async () => {
    // Publication changes use the privileged server path; the database trigger still applies.
    const unpublish = await admin.from("exercises").update({ is_published: false }).eq("id", ids.exercise).select();
    expect(unpublish.error).toBeNull();
    expect(unpublish.data).toHaveLength(1);
    const item = await admin.from("exercise_items").update({ prompt: "changed" }).eq("id", ids.item).select();
    expect(item.error || item.data?.length === 0).toBeTruthy();
    const key = await admin.from("answer_keys").update({ answer: { text: "changed" } }).eq("exercise_item_id", ids.item).select();
    expect(key.error || key.data?.length === 0).toBeTruthy();
  });
  it("rejects assignments for unpublished or unapproved content", async () => {
    const unpublished = await clients.teacher.from("classroom_assignments").insert({ group_id: ids.group, exercise_id: ids.unapproved });
    expect(unpublished.error).not.toBeNull();
    const published = await admin.from("exercises").update({ is_published: true }).eq("id", ids.unapproved);
    expect(published.error).toBeNull();
    try {
      const unknownRights = await clients.teacher.from("classroom_assignments").insert({ group_id: ids.group, exercise_id: ids.unapproved });
      expect(unknownRights.error).not.toBeNull();
    } finally {
      await admin.from("exercises").update({ is_published: false }).eq("id", ids.unapproved);
    }
  });
  it("revokes classroom owner access after the teacher is demoted", async () => {
    const demoted = await admin.from("profiles").update({ role: "student" }).eq("id", ids.teacher);
    expect(demoted.error).toBeNull();
    try {
      expect((await clients.teacher.from("classroom_groups").select().eq("id", ids.group)).data).toEqual([]);
      expect((await clients.teacher.rpc("classroom_roster", { p_assignment_id: ids.assignment })).data).toEqual([]);
      expect((await clients.teacher.rpc("add_classroom_member", { p_group_id: ids.group, p_student_email: `classroom-otherstudent-${stamp}@example.com` })).error).not.toBeNull();
    } finally {
      await admin.from("profiles").update({ role: "teacher" }).eq("id", ids.teacher);
    }
  });

});

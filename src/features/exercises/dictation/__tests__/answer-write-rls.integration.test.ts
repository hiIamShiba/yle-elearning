import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { getPublicEnv } from "@/lib/env";
import type { Database } from "@/lib/supabase/database.types";

const run = process.env.RUN_INTEGRATION === "1";
const stamp = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
const email = `answer-rls-${stamp}@example.com`;
const password = "integration-password-1";
let admin: SupabaseClient<Database>;
let student: SupabaseClient<Database>;
let userId = "";
let courseId = "";
let skillId = "";
let exerciseId = "";
let draftId = "";
let submittedId = "";
let itemIds: string[] = [];
let answerIds: string[] = [];

beforeAll(async () => {
  if (!run) return;
  admin = getSupabaseAdminClient();
  const user = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (user.error || !user.data.user) throw user.error ?? new Error("No fixture user");
  userId = user.data.user.id;
  const env = getPublicEnv();
  student = createClient<Database>(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const login = await student.auth.signInWithPassword({ email, password });
  if (login.error) throw login.error;
  const course = await admin.from("courses").insert({ slug: `answer-course-${stamp}`, name: "Answer RLS Course", is_published: true }).select("id").single();
  if (course.error) throw course.error;
  courseId = course.data.id;
  const skill = await admin.from("skills").insert({ code: `ANSWER-${stamp}`, name: "Answer RLS fixture" }).select("id").single();
  if (skill.error) throw skill.error;
  skillId = skill.data.id;
  await admin.from("course_skills").insert({ course_id: courseId, skill_id: skillId });
  await admin.from("enrollments").insert({ user_id: userId, course_id: courseId, status: "active" });
  const exercise = await admin.from("exercises").insert({ course_id: courseId, skill_id: skillId, slug: `answer-${stamp}`, title: "Answer RLS", exercise_type: "dictation", is_published: false }).select("id").single();
  if (exercise.error) throw exercise.error;
  exerciseId = exercise.data.id;
  const items = await admin.from("exercise_items").insert(Array.from({ length: 5 }, (_, i) => ({ exercise_id: exerciseId, position: i + 1, content: {} }))).select("id, position").order("position");
  if (items.error) throw items.error;
  itemIds = items.data.map(item => item.id);
  const publication = await admin.from("exercises").update({is_published: true}).eq("id", exerciseId);
  if (publication.error) throw publication.error;
  const draft = await admin.from("attempts").insert({ user_id: userId, exercise_id: exerciseId, course_id: courseId }).select("id").single();
  if (draft.error) throw draft.error;
  draftId = draft.data.id;
  const submitted = await admin.from("attempts").insert({ user_id: userId, exercise_id: exerciseId, course_id: courseId, submitted_at: new Date().toISOString(), score: 1, max_score: 1 }).select("id").single();
  if (submitted.error) throw submitted.error;
  submittedId = submitted.data.id;
  const answers = await admin.from("attempt_answers").insert([
    { attempt_id: draftId, exercise_item_id: itemIds[1], response: { text: "score" }, score: 0 },
    { attempt_id: draftId, exercise_item_id: itemIds[2], response: { text: "correctness" }, is_correct: false },
    { attempt_id: draftId, exercise_item_id: itemIds[3], response: { text: "feedback" }, feedback: [] },
    { attempt_id: submittedId, exercise_item_id: itemIds[0], response: { text: "submitted" } },
  ]).select("id, exercise_item_id, attempt_id");
  if (answers.error) throw answers.error;
  answerIds = [1, 2, 3].map(i => answers.data.find(row => row.exercise_item_id === itemIds[i])!.id);
  answerIds.push(answers.data.find(row => row.attempt_id === submittedId)!.id);
}, 60_000);

afterAll(async () => {
  if (!run || !admin) return;
  const errors: unknown[] = [];
  if (userId) { const result = await admin.auth.admin.deleteUser(userId); if (result.error) errors.push(result.error); }
  if (exerciseId) { const result = await admin.from("exercises").delete().eq("id", exerciseId); if (result.error) errors.push(result.error); }
  if (skillId) { const result = await admin.from("skills").delete().eq("id", skillId); if (result.error) errors.push(result.error); }
  if (courseId) { const result = await admin.from("courses").delete().eq("id", courseId); if (result.error) errors.push(result.error); }
  if (errors.length) throw new AggregateError(errors, "Fixture cleanup failed");
}, 60_000);

describe.skipIf(!run)("student answer write RLS", () => {
  it("allows inserting and editing an ungraded draft answer", async () => {
    const inserted = await student.from("attempt_answers").insert({ attempt_id: draftId, exercise_item_id: itemIds[0], response: { text: "draft" } }).select("id, response").single();
    expect(inserted.error).toBeNull();
    expect(inserted.data?.response).toEqual({ text: "draft" });
    const updated = await student.from("attempt_answers").update({ response: { text: "edited" } }).eq("id", inserted.data!.id).select("response");
    expect(updated.error).toBeNull();
    expect(updated.data).toEqual([{ response: { text: "edited" } }]);
  });

  it.each([[0, "score"], [1, "correctness"], [2, "feedback"], [3, "submitted"]] as const)("filters updates when marker %s is set and preserves the original", async (index, original) => {
    const update = await student.from("attempt_answers").update({ response: { text: "forged" } }).eq("id", answerIds[index]).select("id");
    expect(update.error).toBeNull();
    expect(update.data).toEqual([]);
    const read = await student.from("attempt_answers").select("response").eq("id", answerIds[index]).single();
    expect(read.error).toBeNull();
    expect(read.data?.response).toEqual({ text: original });
  });

  it("rejects adding an answer to a submitted attempt", async () => {
    const insert = await student.from("attempt_answers").insert({ attempt_id: submittedId, exercise_item_id: itemIds[4], response: { text: "late" } });
    expect(insert.error?.code).toBe("42501");
    const read = await student.from("attempt_answers").select("id").eq("attempt_id", submittedId).eq("exercise_item_id", itemIds[4]);
    expect(read.error).toBeNull();
    expect(read.data).toEqual([]);
  });
});

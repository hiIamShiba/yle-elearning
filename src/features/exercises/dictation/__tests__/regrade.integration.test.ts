import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

import { submitDictation } from "@/features/exercises/dictation/actions";
import { gradeDictation } from "@/features/exercises/dictation/scoring";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import type { Database } from "@/lib/supabase/database.types";
import { seedWorkflow, type SeedStore } from "@/../scripts/seed-content";

// Only the Next request cookie boundary is replaced; SSR clients and auth remain real.
const cookies = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({
    getAll: () => [...cookies].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string) => { cookies.set(name, value); },
  }),
}));

const run = process.env.RUN_INTEGRATION === "1";
const stamp = crypto.randomUUID();
const email = `regrade-${stamp}@example.com`;
const password = "integration-password-1";
const config = { mode: "word_accuracy", ignoreCase: true, ignorePunctuation: true } as const;
const fixtures = [
  { transcript: "one two", response: "  ONE!  " },
  { transcript: "red blue", response: "red" },
  { transcript: "a b c d e f", response: "a" },
];
const responseSchema = z.object({ text: z.string() });
const answerSchema = z.object({ transcript: z.string() });
const configSchema = z.object({ mode: z.literal("word_accuracy"), ignoreCase: z.boolean(), ignorePunctuation: z.boolean() });
type PersistedRow = { position: number; score: number | null; response: string; transcript: string; config: z.infer<typeof configSchema>; feedback: unknown };
let admin: SupabaseClient<Database>;
let userId = "";
let courseId = "";
let skillId = "";
let exerciseId = "";
let attemptId = "";
let attemptScore: number | null = null;
let rows: PersistedRow[] = [];

beforeAll(async () => {
  if (!run) return;
  admin = getSupabaseAdminClient();
  const user = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (user.error || !user.data.user) throw user.error ?? new Error("No fixture user");
  userId = user.data.user.id;
  const session = await getSupabaseServerClient();
  const login = await session.auth.signInWithPassword({ email, password });
  if (login.error) throw login.error;
  const course = await admin.from("courses").insert({ slug: `regrade-course-${stamp}`, name: "Regrade Course", is_published: true }).select("id").single();
  if (course.error) throw course.error;
  courseId = course.data.id;
  const skill = await admin.from("skills").insert({ code: `REGRADE-${stamp}`, name: "Regrade fixture" }).select("id").single();
  if (skill.error) throw skill.error;
  skillId = skill.data.id;
  await admin.from("course_skills").insert({ course_id: courseId, skill_id: skillId });
  await admin.from("enrollments").insert({ user_id: userId, course_id: courseId, status: "active" });
  const exercise = await admin.from("exercises").insert({ course_id: courseId, skill_id: skillId, slug: `regrade-${stamp}`, title: "Regrade fixture", exercise_type: "dictation", is_published: false }).select("id").single();
  if (exercise.error) throw exercise.error;
  exerciseId = exercise.data.id;
  const items = await admin.from("exercise_items").insert(fixtures.map((_, i) => ({ exercise_id: exerciseId, position: i + 1, content: {} }))).select("id, position").order("position");
  if (items.error) throw items.error;
  const keys = await admin.from("answer_keys").insert(items.data.map(item => ({ exercise_item_id: item.id, answer: { transcript: fixtures[item.position - 1].transcript }, scoring_config: config })));
  if (keys.error) throw keys.error;
  const publication = await admin.from("exercises").update({is_published: true}).eq("id", exerciseId);
  if (publication.error) throw publication.error;

  const request = { exerciseId, submissionId: crypto.randomUUID(), answers: items.data.map(item => ({ exerciseItemId: item.id, response: fixtures[item.position - 1].response })).reverse() };
  const [submitted, repeated] = await Promise.all([submitDictation(request), submitDictation(request)]);
  expect(repeated).toEqual(submitted);
  const conflicting = await submitDictation({ ...request, answers: request.answers.map(answer => ({ ...answer, response: "changed" })) });
  expect(conflicting.ok).toBe(false);
  const count = await admin.from("attempts").select("id", { count: "exact", head: true }).eq("id", request.submissionId);
  expect(count.count).toBe(1);
  const sessionRpc = await session.rpc("save_dictation_submission", { p_submission_id: crypto.randomUUID(), p_user_id: userId, p_exercise_id: exerciseId, p_assignment_id: null as unknown as string, p_request: [], p_result: {}, p_answers: [], p_expected: [] });
  expect(sessionRpc.error).not.toBeNull();
  const brokenId = crypto.randomUUID();
  const broken = await admin.rpc("save_dictation_submission", { p_submission_id: brokenId, p_user_id: userId, p_exercise_id: exerciseId, p_assignment_id: null as unknown as string, p_request: [], p_result: { score: 1 }, p_answers: [{ exercise_item_id: "invalid" }], p_expected: items.data.map(item => ({ id: item.id, answer: { transcript: fixtures[item.position - 1].transcript }, config })) });
  expect(broken.error).not.toBeNull();
  const rolledBack = await admin.from("attempts").select("id").eq("id", brokenId);
  expect(rolledBack.data).toEqual([]);
  if (!submitted.ok) throw new Error(`Submission failed: ${submitted.error}`);
  attemptId = submitted.attemptId;
  const attempt = await admin.from("attempts").select("score, user_id, submitted_at").eq("id", attemptId).single();
  if (attempt.error) throw attempt.error;
  expect(attempt.data.user_id).toBe(userId);
  expect(attempt.data.submitted_at).not.toBeNull();
  attemptScore = attempt.data.score;
  const saved = await admin.from("attempt_answers").select("exercise_item_id, response, score, feedback").eq("attempt_id", attemptId);
  if (saved.error) throw saved.error;
  const savedReviews = await admin.from("attempt_item_reviews").select("exercise_item_id, feedback").eq("attempt_id", attemptId);
  if (savedReviews.error) throw savedReviews.error;
  const savedKeys = await admin.from("answer_keys").select("exercise_item_id, answer, scoring_config").in("exercise_item_id", items.data.map(item => item.id));
  if (savedKeys.error) throw savedKeys.error;
  expect(saved.data).toHaveLength(fixtures.length);
  expect(saved.data.every(row => row.feedback === null)).toBe(true);
  expect(savedReviews.data).toHaveLength(fixtures.length);
  expect(savedKeys.data).toHaveLength(fixtures.length);
  rows = saved.data.map(row => {
    const item = items.data.find(value => value.id === row.exercise_item_id);
    const review = savedReviews.data.find(value => value.exercise_item_id === row.exercise_item_id);
    const key = savedKeys.data.find(value => value.exercise_item_id === row.exercise_item_id);
    if (!item || !review || !key) throw new Error("Missing persisted item, review, or answer key");
    return { position: item.position, score: row.score, response: responseSchema.parse(row.response).text, transcript: answerSchema.parse(key.answer).transcript, config: configSchema.parse(key.scoring_config), feedback: review.feedback };
  });
}, 60_000);

afterAll(async () => {
  if (!run || !admin) return;
  const errors: unknown[] = [];
  // The user cascade removes even a partially written attempt if submission fails.
  if (userId) { const result = await admin.auth.admin.deleteUser(userId); if (result.error) errors.push(result.error); }
  if (exerciseId) { const result = await admin.from("exercises").delete().eq("id", exerciseId); if (result.error) errors.push(result.error); }
  if (skillId) { const result = await admin.from("skills").delete().eq("id", skillId); if (result.error) errors.push(result.error); }
  if (courseId) { const result = await admin.from("courses").delete().eq("id", courseId); if (result.error) errors.push(result.error); }
  cookies.clear();
  if (errors.length) throw new AggregateError(errors, "Fixture cleanup failed");
}, 60_000);

function regrade(row: PersistedRow) {
  return gradeDictation({ expected: row.transcript, response: row.response, config: row.config });
}

function orderedGrades(input: PersistedRow[]) {
  return [...input].sort((a, b) => a.position - b.position).map(regrade);
}

describe.skipIf(!run)("persisted dictation regrading", () => {
  it("refuses reseeding grading changes after a real submitted answer without writes", async () => {
    const courseSlug = `regrade-seed-${stamp}`;
    const skillCode = `SEED${stamp.replace(/-/g, "").replace(/[0-9a-f]/g, c => String.fromCharCode(65 + parseInt(c, 16))).toUpperCase()}`;
    const objectKey = `courses/${courseSlug}/${skillCode}/exercise/audio/6f1c9a30-5b2e-4d18-9a47-3e8c1b7d2042.wav`;
    const content = { courseSlug, skillCode, exerciseType: "dictation", slug: "exercise", title: "Seed regression", instructions: "Listen", source: { provider: "test", sourceUrl: null, permissionStatus: "owned" }, publish: true, audio: { mimeType: "audio/wav", objectKey }, items: [{ position: 1, transcript: "one two" }] };
    const wav = Buffer.alloc(2044); wav.write("RIFF"); wav.writeUInt32LE(2036, 4); wav.write("WAVEfmt ", 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(1000, 24); wav.writeUInt32LE(2000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write("data", 36); wav.writeUInt32LE(2000, 40);
    const timings = [{ position: 1, startMs: 0, endMs: 1000, transcriptSha256: createHash("sha256").update("one two").digest("hex") }];
    const db: SupabaseClient = admin;
    let object: { sha256: string; size: number; mimeType: string } | null = null;
    const writes: string[] = [];
    const store: SeedStore = {
      async find(table, keys) { let q = db.from(table).select("*"); for (const [k, v] of Object.entries(keys)) q = q.eq(k, v); const result = await q.maybeSingle(); if (result.error) throw result.error; return result.data; },
      async list(table, keys) { let q = db.from(table).select("*"); for (const [k, v] of Object.entries(keys)) q = q.eq(k, v); const result = await q; if (result.error) throw result.error; return result.data ?? []; },
      async upsert(table, keys, values) { writes.push(table); const old = await this.find(table, keys); if (old) { let q = db.from(table).update(values); for (const [k, v] of Object.entries(keys)) q = q.eq(k, v); const result = await q.select().single(); if (result.error) throw result.error; return result.data; } const result = await db.from(table).insert({ ...keys, ...values }).select().single(); if (result.error) throw result.error; return result.data; },
      async head() { return object; },
      async put(_key, bytes, mimeType, sha256) { writes.push("object"); object = { sha256, size: bytes.length, mimeType }; },
    };
    let seedExerciseId = "", seedAttemptId = "";
    try {
      const seeded = await seedWorkflow(store, { content, wav, timings });
      seedExerciseId = String(seeded.exerciseId);
      const seededCourse = await store.find("courses", { slug: courseSlug });
      if (!seededCourse) throw new Error("Missing seeded course");
      const enrolled = await admin.from("enrollments").insert({ user_id: userId, course_id: String(seededCourse.id), status: "active" });
      if (enrolled.error) throw enrolled.error;
      const item = await store.find("exercise_items", { exercise_id: seedExerciseId, position: 1 });
      if (!item) throw new Error("Missing seeded item");
      const submitted = await submitDictation({ exerciseId: seedExerciseId, answers: [{ exerciseItemId: String(item.id), response: "one" }] });
      if (!submitted.ok) throw new Error(submitted.error);
      seedAttemptId = submitted.attemptId;
      const beforeKey = await store.find("answer_keys", { exercise_item_id: item.id });
      const beforeAnswers = await store.list("attempt_answers", { attempt_id: seedAttemptId });
      expect(beforeAnswers).toHaveLength(1);
      expect(beforeAnswers[0].score).toBe(0.5);
      writes.length = 0;
      await seedWorkflow(store, { content, wav, timings });
      expect(writes).toEqual([]);
      content.items[0].transcript = "one three";
      timings[0].transcriptSha256 = createHash("sha256").update("one three").digest("hex");
      wav[100] = 1;
      await expect(seedWorkflow(store, { content, wav, timings })).rejects.toThrow(/attempt answers/i);
      expect(writes).toEqual([]);
      expect(await store.find("answer_keys", { exercise_item_id: item.id })).toEqual(beforeKey);
      expect(await store.list("attempt_answers", { attempt_id: seedAttemptId })).toEqual(beforeAnswers);
      content.items[0].transcript = "one two";
      timings[0].transcriptSha256 = createHash("sha256").update("one two").digest("hex");
      const changedConfig = { ...config, ignoreCase: false };
      const draft = await admin.from("exercises").update({is_published: false}).eq("id", seedExerciseId);
      if (draft.error) throw draft.error;
      const updated = await admin.from("answer_keys").update({ scoring_config: changedConfig }).eq("exercise_item_id", String(item.id));
      if (updated.error) throw updated.error;
      const configKey = await store.find("answer_keys", { exercise_item_id: item.id });
      await expect(seedWorkflow(store, { content, wav, timings })).rejects.toThrow(/attempt answers/i);
      expect(writes).toEqual([]);
      expect(await store.find("answer_keys", { exercise_item_id: item.id })).toEqual(configKey);
      expect(await store.list("attempt_answers", { attempt_id: seedAttemptId })).toEqual(beforeAnswers);
    } finally {
      const errors: unknown[] = [];
      if (seedExerciseId) { const r = await admin.from("attempts").delete().eq("exercise_id", seedExerciseId); if (r.error) errors.push(r.error); }
      if (seedExerciseId) { const r = await admin.from("exercises").delete().eq("id", seedExerciseId); if (r.error) errors.push(r.error); }
      { const r = await db.from("media_assets").delete().eq("object_key", objectKey); if (r.error) errors.push(r.error); }
      const course = await store.find("courses", { slug: courseSlug }).catch((error: unknown) => { errors.push(error); return null; });
      const skill = await store.find("skills", { code: skillCode }).catch((error: unknown) => { errors.push(error); return null; });
      if (course) { const r = await db.from("courses").delete().eq("id", course.id); if (r.error) errors.push(r.error); }
      if (skill) { const r = await db.from("skills").delete().eq("id", skill.id); if (r.error) errors.push(r.error); }
      if (errors.length) throw new AggregateError(errors, "Seed regression cleanup failed");
    }
  });
  it("reproduces every saved score and the exact position-ordered mean", () => {
    const ordered = [...rows].sort((a, b) => a.position - b.position);
    expect(ordered.map(row => row.response)).toEqual(fixtures.map(fixture => fixture.response));
    const grades = orderedGrades(rows);
    expect(grades.map(grade => grade.score)).toEqual([1 / 2, 1 / 2, 1 / 6]);
    grades.forEach((grade, index) => {
      expect(grade.score).toBe(ordered[index].score);
      expect(ordered[index].feedback).toMatchObject({
        mode: "dictation",
        diff: grade.diff,
        context: { position: index + 1 },
      });
    });
    expect(grades.reduce((sum, grade) => sum + grade.score, 0) / grades.length).toBe(attemptScore);
  });

  it("reproduces identical scores and diffs over ten runs", () => {
    const first = orderedGrades(rows);
    for (let i = 0; i < 10; i++) {
      const again = orderedGrades(rows);
      again.forEach((grade, index) => { expect(grade.score).toBe(first[index].score); expect(grade.diff).toEqual(first[index].diff); });
    }
  });

  it("regrades reversed rows with the same stable position-ordered sum", () => {
    const sorted = [...rows].sort((a, b) => a.position - b.position);
    const forward = orderedGrades(sorted);
    const reversed = orderedGrades([...sorted].reverse());
    // These fractions expose a change to naive read-order accumulation.
    const rawForward = sorted.map(regrade).reduce((sum, grade) => sum + grade.score, 0);
    const rawReverse = [...sorted].reverse().map(regrade).reduce((sum, grade) => sum + grade.score, 0);
    expect(rawForward).not.toBe(rawReverse);
    expect(reversed.map(grade => grade.diff)).toEqual(forward.map(grade => grade.diff));
    reversed.forEach((grade, index) => expect(grade.score).toBe(forward[index].score));
    expect(reversed.reduce((sum, grade) => sum + grade.score, 0) / reversed.length).toBe(attemptScore);
  });
});

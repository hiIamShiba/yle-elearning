import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";

import { submitDictation } from "@/features/exercises/dictation/actions";
import { gradeDictation } from "@/features/exercises/dictation/scoring";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import type { Database } from "@/lib/supabase/database.types";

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
  const skill = await admin.from("skills").insert({ code: `REGRADE-${stamp}`, name: "Regrade fixture" }).select("id").single();
  if (skill.error) throw skill.error;
  skillId = skill.data.id;
  const exercise = await admin.from("exercises").insert({ skill_id: skillId, slug: `regrade-${stamp}`, title: "Regrade fixture", exercise_type: "dictation", is_published: true }).select("id").single();
  if (exercise.error) throw exercise.error;
  exerciseId = exercise.data.id;
  const items = await admin.from("exercise_items").insert(fixtures.map((_, i) => ({ exercise_id: exerciseId, position: i + 1, content: {} }))).select("id, position").order("position");
  if (items.error) throw items.error;
  const keys = await admin.from("answer_keys").insert(items.data.map(item => ({ exercise_item_id: item.id, answer: { transcript: fixtures[item.position - 1].transcript }, scoring_config: config })));
  if (keys.error) throw keys.error;

  const submitted = await submitDictation({ exerciseId, answers: items.data.map(item => ({ exerciseItemId: item.id, response: fixtures[item.position - 1].response })).reverse() });
  if (!submitted.ok) throw new Error(`Submission failed: ${submitted.error}`);
  attemptId = submitted.attemptId;
  const attempt = await admin.from("attempts").select("score, user_id, submitted_at").eq("id", attemptId).single();
  if (attempt.error) throw attempt.error;
  expect(attempt.data.user_id).toBe(userId);
  expect(attempt.data.submitted_at).not.toBeNull();
  attemptScore = attempt.data.score;
  const saved = await admin.from("attempt_answers").select("exercise_item_id, response, score, feedback").eq("attempt_id", attemptId);
  if (saved.error) throw saved.error;
  const savedKeys = await admin.from("answer_keys").select("exercise_item_id, answer, scoring_config").in("exercise_item_id", items.data.map(item => item.id));
  if (savedKeys.error) throw savedKeys.error;
  expect(saved.data).toHaveLength(fixtures.length);
  expect(savedKeys.data).toHaveLength(fixtures.length);
  rows = saved.data.map(row => {
    const item = items.data.find(value => value.id === row.exercise_item_id);
    const key = savedKeys.data.find(value => value.exercise_item_id === row.exercise_item_id);
    if (!item || !key) throw new Error("Missing persisted item or answer key");
    return { position: item.position, score: row.score, response: responseSchema.parse(row.response).text, transcript: answerSchema.parse(key.answer).transcript, config: configSchema.parse(key.scoring_config), feedback: row.feedback };
  });
}, 60_000);

afterAll(async () => {
  if (!run || !admin) return;
  const errors: unknown[] = [];
  // The user cascade removes even a partially written attempt if submission fails.
  if (userId) { const result = await admin.auth.admin.deleteUser(userId); if (result.error) errors.push(result.error); }
  if (exerciseId) { const result = await admin.from("exercises").delete().eq("id", exerciseId); if (result.error) errors.push(result.error); }
  if (skillId) { const result = await admin.from("skills").delete().eq("id", skillId); if (result.error) errors.push(result.error); }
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
  it("reproduces every saved score and the exact position-ordered mean", () => {
    const ordered = [...rows].sort((a, b) => a.position - b.position);
    expect(ordered.map(row => row.response)).toEqual(fixtures.map(fixture => fixture.response));
    const grades = orderedGrades(rows);
    expect(grades.map(grade => grade.score)).toEqual([1 / 2, 1 / 2, 1 / 6]);
    grades.forEach((grade, index) => {
      expect(grade.score).toBe(ordered[index].score);
      expect(grade.diff).toEqual(ordered[index].feedback);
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

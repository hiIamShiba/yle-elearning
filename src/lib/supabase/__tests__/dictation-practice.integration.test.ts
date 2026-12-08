import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { loadPracticeResult } from "@/features/exercises/dictation/practice/loader";
import { getPublicEnv } from "@/lib/env";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Database, Json } from "@/lib/supabase/database.types";

vi.mock("server-only", () => ({}));
const { getUser, getSupabaseServerClient } = vi.hoisted(() => ({
  getUser: vi.fn(), getSupabaseServerClient: vi.fn(),
}));
vi.mock("@/lib/auth/get-user", () => ({ getUser }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient }));

const run = process.env.RUN_INTEGRATION === "1";
const nonce = randomUUID();
const password = `practice-integration-${nonce}`;
const lines = [
  { position: 1, study_text: "Jasper collects purple shells." },
  { position: 2, study_text: "Mabel paints quiet villages.", speaker_label: "Narrator" },
  { position: 3, study_text: "Curious neighbours gather plums." },
  { position: 4, study_text: "An owl watched the garden." },
];
const feedback = { exact: false, words: [], gaps: [], cue: "Listen again" };

function required<T>(result: { data: T; error: unknown }): NonNullable<T> {
  if (result.error) throw result.error;
  if (result.data == null) throw new Error("Expected a database response");
  return result.data;
}

function sessionOf(value: Json) {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const { session } = value;
    if (session && typeof session === "object" && !Array.isArray(session) &&
        typeof session.id === "string" && typeof session.revision === "number") {
      return { id: session.id, revision: session.revision };
    }
  }
  throw new Error("Expected practice session identity");
}

describe.skipIf(!run)("revision-scoped dictation practice database", () => {
  let admin: SupabaseClient<Database>;
  let learner: SupabaseClient<Database>;
  let otherLearner: SupabaseClient<Database>;
  let anon: SupabaseClient<Database>;
  let userId: string;
  let otherId: string;
  let courseId: string;
  let skillId: string;
  let exerciseId: string;
  let unrelatedItemId: string;
  let contentRevision: number;
  let itemIds: string[];

  beforeAll(async () => {
    admin = getSupabaseAdminClient();
    const env = getPublicEnv();
    const client = () => createClient<Database>(
      env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
    learner = client();
    otherLearner = client();
    anon = client();

    async function createStudent(suffix: string, studentClient: SupabaseClient<Database>) {
      const email = `practice-${nonce}-${suffix}@example.com`;
      const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
      if (created.error) throw created.error;
      const signedIn = await studentClient.auth.signInWithPassword({ email, password });
      if (signedIn.error) throw signedIn.error;
      return created.data.user.id;
    }
    userId = await createStudent("one", learner);
    otherId = await createStudent("two", otherLearner);
    courseId = required(await admin.from("courses").insert({
      name: "Practice integration", slug: `practice-${nonce}`, is_published: true,
    }).select("id").single()).id;
    skillId = required(await admin.from("skills").insert({
      code: `TEST-${nonce}`, name: "Practice integration",
    }).select("id").single()).id;
    const enrollment = await admin.from("enrollments").insert([
      { user_id: userId, course_id: courseId, status: "active" },
      { user_id: otherId, course_id: courseId, status: "active" },
    ]);
    if (enrollment.error) throw enrollment.error;

    async function createExercise(suffix: string) {
      return required(await admin.from("exercises").insert({
        course_id: courseId, skill_id: skillId, slug: `practice-${suffix}-${nonce}`,
        title: "Practice integration", exercise_type: "dictation",
        source_provider: "original", permission_status: "owned",
      }).select("id").single()).id;
    }
    exerciseId = await createExercise("pilot");
    const unrelatedExerciseId = await createExercise("unrelated");
    unrelatedItemId = required(await admin.from("exercise_items").insert({
      exercise_id: unrelatedExerciseId, position: 1, content: {},
    }).select("id").single()).id;
    const items = required(await admin.from("exercise_items").insert(
      lines.map(({ position }) => ({ exercise_id: exerciseId, position, content: {} })),
    ).select("id,position").order("position"));
    itemIds = items.map(({ id }) => id);
    const keys = await admin.from("answer_keys").insert(items.map(({ id }, index) => ({
      exercise_item_id: id, answer: { transcript: lines[index].study_text }, scoring_config: {},
    })));
    if (keys.error) throw keys.error;
    contentRevision = required(await admin.from("exercises").update({ is_published: true })
      .eq("id", exerciseId).select("content_revision").single()).content_revision;
  });

  afterAll(async () => {
    if (courseId) {
      const deleted = await admin.from("exercises").delete().eq("course_id", courseId);
      if (deleted.error) throw deleted.error;
      const course = await admin.from("courses").delete().eq("id", courseId);
      if (course.error) throw course.error;
    }
    if (skillId) await admin.from("skills").delete().eq("id", skillId);
    if (userId) await admin.auth.admin.deleteUser(userId);
    if (otherId) await admin.auth.admin.deleteUser(otherId);
  });

  it("publishes only complete aligned copies and isolates the study material and sessions", async () => {
    const availability = { p_user_id: userId, p_exercise_ids: [exerciseId, randomUUID()] };
    expect(required(await admin.rpc("dictation_practice_available_ids", availability))).toEqual([]);
    const publishArgs = { p_exercise_id: exerciseId, p_content_revision: contentRevision };
    const misaligned = await admin.rpc("publish_dictation_study", {
      ...publishArgs, p_lines: [{ ...lines[0], study_text: "wrong" }, ...lines.slice(1)],
    });
    expect(misaligned.error?.message).toBe("study_lines_misaligned");
    const permission = await learner.rpc("publish_dictation_study", { ...publishArgs, p_lines: lines });
    expect(permission.error).toBeTruthy();
    expect((await admin.rpc("publish_dictation_study", { ...publishArgs, p_lines: lines })).error).toBeNull();
    expect(required(await admin.rpc("dictation_practice_available_ids", availability))).toEqual([exerciseId]);
    expect(required(await admin.rpc("dictation_practice_available_ids", { p_user_id: userId, p_exercise_ids: [] })))
      .toEqual([]);
    expect((await learner.rpc("dictation_practice_available_ids", availability)).error).toBeTruthy();
    expect((await anon.rpc("dictation_practice_available_ids", availability)).error).toBeTruthy();

    const starts = await Promise.all([
      admin.rpc("start_dictation_practice", { p_user_id: userId, p_exercise_id: exerciseId, p_tab: "dictation" }),
      admin.rpc("start_dictation_practice", { p_user_id: userId, p_exercise_id: exerciseId, p_tab: "dictation" }),
    ]);
    const first = sessionOf(required(starts[0]));
    expect(sessionOf(required(starts[1]))).toEqual(first);
    expect(JSON.stringify(starts[0].data)).not.toContain(lines[0].study_text);
    expect((await anon.from("dictation_practice_sessions").select("id")).error).toBeTruthy();
    expect((await anon.from("dictation_study_lines").select("study_text")).error).toBeTruthy();
    expect((await learner.from("dictation_study_lines").select("study_text")).error).toBeTruthy();
    expect((await learner.from("answer_keys").select("answer").eq("exercise_item_id", itemIds[0])).data).toEqual([]);
    expect(required(await learner.from("dictation_practice_sessions").select("id").eq("id", first.id))).toEqual([{ id: first.id }]);
    expect(required(await otherLearner.from("dictation_practice_sessions").select("id").eq("id", first.id))).toEqual([]);
    expect(required(await otherLearner.from("dictation_practice_items").select("position").eq("session_id", first.id))).toEqual([]);

    const mutation = { p_user_id: userId, p_session_id: first.id, p_operation: "transcript" };
    expect((await learner.rpc("mutate_dictation_practice", mutation)).error).toBeTruthy();
    expect((await anon.rpc("mutate_dictation_practice", mutation)).error).toBeTruthy();
    expect((await admin.rpc("mutate_dictation_practice", { ...mutation, p_user_id: otherId })).error?.message)
      .toBe("practice_unavailable");
  });

  it("serializes draft saves and retries, preserves category precedence, and seals independent history", async () => {
    const start = sessionOf(required(await admin.rpc("start_dictation_practice", {
      p_user_id: userId, p_exercise_id: exerciseId, p_tab: "dictation",
    })));
    const mutate = (p_operation: string, p_input?: Json, p_session_id = start.id) =>
      admin.rpc("mutate_dictation_practice", { p_user_id: userId, p_session_id, p_operation, p_input });

    const saves = await Promise.all([
      mutate("save", { revision: start.revision, itemId: itemIds[0], draft: "first draft" }),
      mutate("save", { revision: start.revision, itemId: itemIds[0], draft: "second draft" }),
    ]);
    expect(saves.filter(({ error }) => !error)).toHaveLength(1);
    expect(saves.find(({ error }) => error)?.error).toMatchObject({ message: "stale_revision", code: "PT409" });
    expect(required(await learner.from("dictation_practice_items").select("draft").eq("session_id", start.id)
      .eq("exercise_item_id", itemIds[0]).single()).draft).toBe(saves[0].error ? "second draft" : "first draft");

    expect((await mutate("reveal", { itemId: itemIds[0] })).error?.message).toBe("reveal_unavailable");
    const firstCheck = {
      itemId: itemIds[0], requestId: randomUUID(), contentRevision,
      response: { text: "Jasper collects purple shell", unheard: false }, feedback,
    };
    expect((await mutate("check", { ...firstCheck, itemId: unrelatedItemId })).error?.message)
      .toBe("practice_unavailable");
    expect((await mutate("check", { ...firstCheck, response: { text: "", unheard: false } })).error?.message)
      .toBe("invalid_check");

    for (const check of await Promise.all([mutate("check", firstCheck), mutate("check", firstCheck)])) {
      expect(required(check)).toMatchObject({ feedback, items: [{ check_count: 1 }, {}, {}, {}] });
      expect(JSON.stringify(check.data)).not.toContain(lines[0].study_text);
    }
    const transcript = required(await mutate("transcript"));
    expect(transcript).toMatchObject({
      session: { active_tab: "transcript", transcript_opened_at: expect.any(String) },
      lines: lines.map((line, index) => ({ ...line, exercise_item_id: itemIds[index] })),
    });
    required(await mutate("replay", { itemId: itemIds[0], checkCount: 1 }));
    const corrected = required(await mutate("check", {
      ...firstCheck, requestId: randomUUID(),
      response: { text: lines[0].study_text, unheard: false }, feedback: { ...feedback, exact: true },
    }));
    expect((await mutate("save", {
      revision: sessionOf(corrected).revision, itemId: itemIds[0], draft: "Edited after checking",
    })).error?.message).toBe("sentence_sealed");
    expect(required(await mutate("load"))).toMatchObject({ items: [
      { draft: lines[0].study_text, latest_feedback: { exact: true } }, {}, {}, {},
    ] });
    expect(required(await mutate("check", firstCheck))).toMatchObject({
      feedback,
      items: [{ check_count: 2, corrected_after_replay: true }, {}, {}, {}],
    });
    expect((await mutate("check", { ...firstCheck, requestId: randomUUID() })).error?.message).toBe("sentence_sealed");

    const secondCheck = { ...firstCheck, itemId: itemIds[1], requestId: randomUUID() };
    required(await mutate("check", { ...secondCheck, response: { text: "", unheard: true } }));
    expect(required(await mutate("reveal", { itemId: itemIds[1] }))).toMatchObject({
      line: { exercise_item_id: itemIds[1], ...lines[1] },
    });
    required(await mutate("check", {
      ...secondCheck, requestId: randomUUID(),
      response: { text: lines[1].study_text, unheard: false }, feedback: { ...feedback, exact: true },
    }));
    required(await mutate("check", {
      ...firstCheck, itemId: itemIds[3], requestId: randomUUID(),
      response: { text: lines[3].study_text, unheard: false }, feedback: { ...feedback, exact: true },
    }));
    expect((await mutate("finish")).error?.message).toBe("unresolved_lines");
    const finishes = await Promise.all([
      mutate("finish", { confirmUnresolved: true }),
      mutate("finish", { confirmUnresolved: true }),
    ]);
    for (const finish of finishes) {
      expect(required(finish)).toMatchObject({
        result: { id: start.id, summary: {
          total: 4, firstExact: 1, corrected: 1, revealed: 1, unresolved: 1,
          correctedAfterReplay: 1, transcriptOpenedBeforeFirstCheck: false,
        } },
      });
    }
    expect(finishes[1].data).toEqual(finishes[0].data);

    const result = required(await learner.from("dictation_practice_results").select("summary").eq("id", start.id).single());
    expect(required(await otherLearner.from("dictation_practice_results").select("id").eq("id", start.id))).toEqual([]);
    expect(required(await learner.from("attempts").select("assignment_id,is_completed,score,max_score").eq("id", start.id).single()))
      .toEqual({ assignment_id: null, is_completed: true, score: 1, max_score: 4 });
    const review = required(await admin.rpc("start_dictation_practice", {
      p_user_id: userId, p_exercise_id: exerciseId, p_tab: "dictation", p_review_result_id: start.id,
    }));
    const reviewId = sessionOf(review).id;
    expect(reviewId).not.toBe(start.id);
    expect(review).toMatchObject({ items: [
      { exercise_item_id: itemIds[0] }, { exercise_item_id: itemIds[1] }, { exercise_item_id: itemIds[2] },
    ] });
    expect(required(await mutate("finish", { confirmUnresolved: true }, reviewId))).toMatchObject({
      reviewSummary: { total: 3, unresolved: 3 }, result: { id: start.id, summary: result.summary },
    });
    expect(required(await learner.from("dictation_practice_results").select("id").eq("exercise_id", exerciseId)))
      .toEqual([{ id: start.id }]);
  });

  it("blocks revoked enrollment, pausing and stale revisions while retaining completed owner history", async () => {
    const available = () => admin.rpc("dictation_practice_available_ids", {
      p_user_id: userId, p_exercise_ids: [exerciseId],
    });
    const create = () => admin.rpc("start_dictation_practice", {
      p_user_id: userId, p_exercise_id: exerciseId, p_tab: "dictation",
    });
    const { id } = sessionOf(required(await create()));
    const load = () => admin.rpc("mutate_dictation_practice", {
      p_user_id: userId, p_session_id: id, p_operation: "load",
    });
    expect((await admin.from("enrollments").delete().eq("user_id", userId).eq("course_id", courseId)).error).toBeNull();
    expect(required(await available())).toEqual([]);
    expect((await load()).error?.message).toBe("practice_unavailable");
    expect((await create()).error?.message).toBe("practice_unavailable");
    expect((await admin.from("enrollments").insert({ user_id: userId, course_id: courseId, status: "active" })).error).toBeNull();

    expect((await admin.rpc("publish_dictation_study", {
      p_exercise_id: exerciseId, p_content_revision: contentRevision, p_lines: [], p_enabled: false,
    })).error).toBeNull();
    expect(required(await available())).toEqual([]);
    expect((await load()).error?.message).toBe("practice_unavailable");
    expect((await create()).error?.message).toBe("practice_unavailable");
    expect((await admin.from("exercises").update({ is_published: false }).eq("id", exerciseId)).error).toBeNull();
    expect(required(await available())).toEqual([]);
    const finishedResults = required(await learner.from("dictation_practice_results").select("id").eq("exercise_id", exerciseId));
    expect(finishedResults).toHaveLength(1);
    getUser.mockResolvedValueOnce({ id: userId });
    getSupabaseServerClient.mockResolvedValueOnce(learner);
    await expect(loadPracticeResult(finishedResults[0].id)).resolves.toMatchObject({
      exerciseId, firstCheckMatches: 1, laterCorrections: 1, revealed: 1, unresolved: 1,
      items: [
        { outcome: "later-correction", correctedAfterReplay: true },
        { outcome: "revealed", correctedAfterReplay: false },
        { outcome: "unresolved", correctedAfterReplay: false },
        { outcome: "first-check-match", correctedAfterReplay: false },
      ],
    });
    getUser.mockResolvedValueOnce({ id: otherId });
    getSupabaseServerClient.mockResolvedValueOnce(otherLearner);
    await expect(loadPracticeResult(finishedResults[0].id)).resolves.toBeNull();
    expect((await admin.from("exercise_items").update({ prompt: "Edited draft" }).eq("id", itemIds[0])).error).toBeNull();
    const nextRevision = required(await admin.from("exercises").update({ is_published: true })
      .eq("id", exerciseId).select("content_revision").single()).content_revision;
    expect(nextRevision).toBeGreaterThan(contentRevision);
    expect((await admin.rpc("publish_dictation_study", {
      p_exercise_id: exerciseId, p_content_revision: nextRevision, p_lines: lines,
    })).error).toBeNull();
    expect(required(await available())).toEqual([exerciseId]);
    expect(sessionOf(required(await create())).id).not.toBe(id);
    expect((await load()).error?.message).toBe("practice_unavailable");
  });
});

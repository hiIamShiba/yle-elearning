import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { importExerciseDraft } from "@/features/content/import-exercise";
import { publishExercise } from "@/features/content/publish-exercise";
import type { StructuredExerciseImport } from "@/features/exercises/contracts/types";
import {
  finalizeTimedAttempt,
  loadActiveTimedAttempt,
  saveTimedAttemptAnswers,
  startTimedAttempt,
} from "@/features/exercises/test-runner/lifecycle";
import type { Database } from "@/lib/supabase/database.types";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const runIntegration = process.env.RUN_INTEGRATION === "1";

if (runIntegration && (!url || !anonKey || !serviceKey)) {
  throw new Error("Integration tests require local Supabase credentials.");
}

describe.skipIf(!runIntegration)("timed test attempt lifecycle and RLS", () => {
  const admin = createClient<Database>(url!, serviceKey!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const stamp = randomUUID();
  const courseSlug = `int-timed-${stamp}`;
  const password = "int-timed-password-1";
  let teacherId = "";
  let studentAId = "";
  let studentBId = "";
  let studentAEmail = "";
  let courseId = "";
  let skillId = "";
  let createdReadingSkill = false;
  let exerciseId = "";
  const itemIdsByKey = new Map<string, string>();

  async function paperRevision(id: string) {
    const { data, error } = await admin.from("exercises").select("content_revision").eq("id", id).single();
    if (error) throw error;
    return data.content_revision;
  }

  beforeAll(async () => {
    const tRes = await admin.auth.admin.createUser({
      email: `e2e-int-t-${stamp}@example.com`,
      password,
      email_confirm: true,
    });
    if (tRes.error || !tRes.data.user) throw tRes.error ?? new Error("No teacher");
    teacherId = tRes.data.user.id;
    await admin.from("profiles").update({ role: "teacher" }).eq("id", teacherId);

    studentAEmail = `e2e-int-a-${stamp}@example.com`;
    const aRes = await admin.auth.admin.createUser({
      email: studentAEmail,
      password,
      email_confirm: true,
    });
    if (aRes.error || !aRes.data.user) throw aRes.error ?? new Error("No student A");
    studentAId = aRes.data.user.id;

    const bRes = await admin.auth.admin.createUser({
      email: `e2e-int-b-${stamp}@example.com`,
      password,
      email_confirm: true,
    });
    if (bRes.error || !bRes.data.user) throw bRes.error ?? new Error("No student B");
    studentBId = bRes.data.user.id;

    const course = await admin
      .from("courses")
      .insert({ slug: courseSlug, name: "Integration Timed Test Course", is_published: true })
      .select("id")
      .single();
    if (course.error) throw course.error;
    courseId = course.data.id;

    const existingSkill = await admin.from("skills").select("id").eq("code", "READING").maybeSingle();
    if (existingSkill.data) {
      skillId = existingSkill.data.id;
    } else {
      const createdSkill = await admin.from("skills").insert({ code: "READING", name: "Reading" }).select("id").single();
      if (createdSkill.error) throw createdSkill.error;
      skillId = createdSkill.data.id;
      createdReadingSkill = true;
    }
    const link = await admin.from("course_skills").insert({ course_id: courseId, skill_id: skillId });
    if (link.error) throw link.error;

    await admin.from("teacher_courses").insert({ teacher_id: teacherId, course_id: courseId });
    await admin.from("enrollments").insert({ user_id: studentAId, course_id: courseId, status: "active" });

    const fixturePath = join(
      process.cwd(),
      "src",
      "features",
      "exercises",
      "contracts",
      "fixtures",
      "reading-test.example.json",
    );
    const fixture = JSON.parse(readFileSync(fixturePath, "utf8")) as StructuredExerciseImport;
    fixture.courseSlug = courseSlug;
    fixture.slug = `int-reading-${stamp}`;

    const imported = await importExerciseDraft(admin, fixture, { id: teacherId, role: "teacher" });
    exerciseId = imported.exerciseId;
    await publishExercise(admin, exerciseId, { id: teacherId, role: "teacher" });

    const { data: items } = await admin
      .from("exercise_items")
      .select("id, stable_key")
      .eq("exercise_id", exerciseId);
    for (const item of items ?? []) {
      if (item.stable_key) itemIdsByKey.set(item.stable_key, item.id);
    }
  });

  afterAll(async () => {
    for (const uid of [studentAId, studentBId].filter(Boolean)) {
      await admin.from("attempts").delete().eq("user_id", uid);
    }
    if (exerciseId) await admin.from("exercises").delete().eq("id", exerciseId);
    if (courseId) await admin.from("courses").delete().eq("id", courseId);
    if (createdReadingSkill && skillId) await admin.from("skills").delete().eq("id", skillId);
    for (const uid of [studentAId, studentBId, teacherId].filter(Boolean)) {
      await admin.auth.admin.deleteUser(uid);
    }
  });

  it("handles controlled-clock saves, reload recovery, late save rejection, expiry finalization, and duplicate submit", async () => {
    const q1Id = itemIdsByKey.get("r-q1")!;
    const q2Id = itemIdsByKey.get("r-q2")!;

    const t0 = new Date("2026-11-28T10:00:00.000Z");
    const started = await startTimedAttempt(
      admin,
      { userId: studentAId, exerciseId, expectedRevision: await paperRevision(exerciseId), durationMinutes: 10 },
      t0,
    );
    expect(started.ok).toBe(true);
    if (!started.ok || started.state.status !== "active") throw new Error("Expected active start");
    const attemptId = started.state.attempt.attemptId;
    expect(Date.parse(started.state.attempt.expiresAt!)).toBe(t0.getTime() + 10 * 60_000);

    // Pre-deadline auto-save succeeds.
    const savedBefore = await saveTimedAttemptAnswers(
      admin,
      {
        attemptId,
        userId: studentAId,
        responses: [{ exerciseItemId: q1Id, optionId: "opt-b" }],
      },
      new Date(t0.getTime() + 120_000),
    );
    expect(savedBefore).toMatchObject({ ok: true, status: "saved" });

    // Simulated page reload mid-test recovers saved answers and server deadline.
    const reloaded = await loadActiveTimedAttempt(
      admin,
      { userId: studentAId, exerciseId, expectedRevision: await paperRevision(exerciseId) },
      new Date(t0.getTime() + 300_000),
    );
    expect(reloaded.status).toBe("active");
    if (reloaded.status === "active") {
      expect(reloaded.attempt.attemptId).toBe(attemptId);
      expect(reloaded.attempt.answers[q1Id]).toEqual({ optionId: "opt-b" });
    }

    // Late save racing past expiry is deterministically rejected and leaves DB unchanged.
    const pastDeadline = new Date(t0.getTime() + 10 * 60_000 + 1);
    const lateSave = await saveTimedAttemptAnswers(
      admin,
      {
        attemptId,
        userId: studentAId,
        responses: [
          { exerciseItemId: q1Id, optionId: "opt-a" },
          { exerciseItemId: q2Id, optionId: "club-b" },
        ],
      },
      pastDeadline,
    );
    expect(lateSave).toEqual({ ok: true, status: "expired" });

    // Finalizing after deadline ignores late answers and grades only saved pre-deadline answers.
    const finalized = await finalizeTimedAttempt(
      admin,
      {
        attemptId,
        userId: studentAId,
        reason: "manual",
        responses: [{ exerciseItemId: q2Id, optionId: "club-b" }],
      },
      pastDeadline,
    );
    expect(finalized).toMatchObject({
      ok: true,
      attemptId,
      finalizationReason: "expired",
      score: 1,
      maxScore: 3,
      answeredCount: 1,
      unansweredCount: 2,
    });

    // Duplicate finalization returns the same receipt idempotently.
    const duplicate = await finalizeTimedAttempt(
      admin,
      { attemptId, userId: studentAId, reason: "expired" },
      new Date(pastDeadline.getTime() + 5000),
    );
    expect(duplicate).toEqual(finalized);
  });

  it("enforces RLS and cross-user isolation for active and expired timed attempts", async () => {
    const q1Id = itemIdsByKey.get("r-q1")!;
    const t0 = new Date("2026-11-28T11:00:00.000Z");
    const studentClient = createClient<Database>(url!, anonKey!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const signIn = await studentClient.auth.signInWithPassword({
      email: studentAEmail,
      password,
    });
    if (signIn.error) throw signIn.error;

    // Check RLS before the unique active-attempt index could reject the same insert.
    const timedInsert = await studentClient.from("attempts").insert({
      user_id: studentAId,
      exercise_id: exerciseId,
      metadata: { runner: "timed_test" },
    });
    expect(timedInsert.error?.code).toBe("42501");

    const started = await startTimedAttempt(
      admin,
      { userId: studentAId, exerciseId, expectedRevision: await paperRevision(exerciseId), durationMinutes: 5 },
      t0,
    );
    if (!started.ok || started.state.status !== "active") throw new Error("Expected active start");
    const attemptId = started.state.attempt.attemptId;

    // Student cannot tamper with timed_test attempt metadata or submitted_at directly via client SDK.
    const metaUpdate = await studentClient
      .from("attempts")
      .update({ metadata: { tampered: true } })
      .eq("id", attemptId)
      .select("id");
    expect(metaUpdate.data ?? []).toHaveLength(0);

    const colUpdate = await studentClient
      .from("attempts")
      .update({ submitted_at: new Date().toISOString() })
      .eq("id", attemptId);
    expect(colUpdate.error).not.toBeNull();

    const legitAttemptInsert = await studentClient
      .from("attempts")
      .insert({
        user_id: studentAId,
        exercise_id: exerciseId,
        metadata: { runner: "practice" },
      })
      .select("id")
      .single();
    expect(legitAttemptInsert.error).toBeNull();
    if (legitAttemptInsert.data?.id) {
      await admin.from("attempts").delete().eq("id", legitAttemptInsert.data.id);
    }

    // Active timed_test attempts block direct authenticated and anon writes to attempt_answers.
    const activeDirectInsert = await studentClient.from("attempt_answers").insert({
      attempt_id: attemptId,
      exercise_item_id: q1Id,
      response: { optionId: "opt-b" },
    });
    expect(activeDirectInsert.error).not.toBeNull();

    const anonClient = createClient<Database>(url!, anonKey!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const anonInsert = await anonClient.from("attempt_answers").insert({
      attempt_id: attemptId,
      exercise_item_id: q1Id,
      response: { optionId: "opt-b" },
    });
    expect(anonInsert.error).not.toBeNull();

    // Even if an answer row already exists, authenticated direct UPDATE is blocked on timed_test attempts.
    await admin.from("attempt_answers").upsert(
      { attempt_id: attemptId, exercise_item_id: q1Id, response: { optionId: "opt-a" } },
      { onConflict: "attempt_id,exercise_item_id" },
    );
    const activeDirectUpdate = await studentClient
      .from("attempt_answers")
      .update({ response: { optionId: "opt-b" } })
      .eq("attempt_id", attemptId)
      .eq("exercise_item_id", q1Id)
      .select("id");
    expect(activeDirectUpdate.data ?? []).toHaveLength(0);

    // Non-timed_test attempts still allow legitimate authenticated direct writes on attempt_answers.
    const { data: nonTimedAttempt, error: nonTimedErr } = await admin
      .from("attempts")
      .insert({
        user_id: studentAId,
        exercise_id: exerciseId,
        course_id: courseId,
        metadata: { runner: "practice" },
      })
      .select("id")
      .single();
    if (nonTimedErr) throw nonTimedErr;
    try {
      const legitDirectInsert = await studentClient.from("attempt_answers").insert({
        attempt_id: nonTimedAttempt.id,
        exercise_item_id: q1Id,
        response: { optionId: "opt-b" },
      });
      expect(legitDirectInsert.error).toBeNull();
    } finally {
      await admin.from("attempts").delete().eq("id", nonTimedAttempt.id);
    }

    // Student B cannot finalize or save into Student A's attempt.
    const stolenSave = await saveTimedAttemptAnswers(
      admin,
      { attemptId, userId: studentBId, responses: [{ exerciseItemId: q1Id, optionId: "opt-b" }] },
      t0,
    );
    const missingId = randomUUID();
    const missingSave = await saveTimedAttemptAnswers(
      admin,
      { attemptId: missingId, userId: studentBId, responses: [{ exerciseItemId: q1Id, optionId: "opt-b" }] },
      t0,
    );
    expect(missingSave).toMatchObject({ ok: false, superseded: true });
    expect(stolenSave).toEqual(missingSave);

    const stolenFinalize = await finalizeTimedAttempt(
      admin,
      { attemptId, userId: studentBId, reason: "manual" },
      t0,
    );
    const missingFinalize = await finalizeTimedAttempt(
      admin,
      { attemptId: missingId, userId: studentBId, reason: "manual" },
      t0,
    );
    expect(missingFinalize).toEqual(missingSave);
    expect(stolenFinalize).toEqual(missingFinalize);

    // A rejected save on an owned attempt must not trigger a destructive reload.
    const invalidSave = await saveTimedAttemptAnswers(
      admin,
      { attemptId, userId: studentAId, responses: [{ exerciseItemId: randomUUID(), optionId: "opt-b" }] },
      t0,
    );
    expect(invalidSave).toEqual({ ok: false, error: "Could not save your answers." });

    // Once real wall-clock deadline passes, RLS blocks direct client inserts into attempt_answers.
    await admin
      .from("attempts")
      .update({ expires_at: new Date(Date.now() - 120_000).toISOString() })
      .eq("id", attemptId);

    const lateDirectInsert = await studentClient.from("attempt_answers").insert({
      attempt_id: attemptId,
      exercise_item_id: q1Id,
      response: { optionId: "opt-b" },
    });
    expect(lateDirectInsert.error).not.toBeNull();

    // Clean up pending attempt via finalization.
    const autoFinalized = await loadActiveTimedAttempt(admin, {
      expectedRevision: await paperRevision(exerciseId),
      userId: studentAId,
      exerciseId,
    });
    expect(autoFinalized.status).toBe("expired_finalized");
  });

  it("enforces Part 2 and Part 4 option uniqueness on partial/concurrent saves, supports clear/swap/legacy cleanup, and keeps answer_keys private", async () => {
    const r01Path = join(
      process.cwd(),
      "content",
      "b1-preliminary",
      "reading",
      "reading-test-01.json",
    );
    const r01 = JSON.parse(readFileSync(r01Path, "utf8")) as StructuredExerciseImport;
    r01.courseSlug = courseSlug;
    r01.slug = `int-r01-${stamp}`;

    const imported = await importExerciseDraft(admin, r01, { id: teacherId, role: "teacher" });
    const r01ExerciseId = imported.exerciseId;
    await publishExercise(admin, r01ExerciseId, { id: teacherId, role: "teacher" });

    try {
      const { data: r01Items } = await admin
        .from("exercise_items")
        .select("id, stable_key")
        .eq("exercise_id", r01ExerciseId);
      const r01Map = new Map((r01Items ?? []).map((item) => [item.stable_key!, item.id]));
      const q1Id = r01Map.get("r01-q01")!;
      const q6Id = r01Map.get("r01-q06")!;
      const q7Id = r01Map.get("r01-q07")!;
      const q16Id = r01Map.get("r01-q16")!;
      const q17Id = r01Map.get("r01-q17")!;

      const studentClient = createClient<Database>(url!, anonKey!, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const signIn = await studentClient.auth.signInWithPassword({
        email: studentAEmail,
        password,
      });
      if (signIn.error) throw signIn.error;

      // Pre-submission student reads can see items/parts, never answer_keys.
      const visibleItems = await studentClient
        .from("exercise_items")
        .select("id")
        .eq("exercise_id", r01ExerciseId);
      expect(visibleItems.data).toHaveLength(32);
      const keyRead = await studentClient
        .from("answer_keys")
        .select("exercise_item_id")
        .in("exercise_item_id", [q1Id, q6Id, q16Id]);
      expect(keyRead.data ?? []).toHaveLength(0);

      const t0 = new Date("2026-11-28T12:00:00.000Z");
      const started = await startTimedAttempt(
        admin,
        { userId: studentAId, exerciseId: r01ExerciseId, expectedRevision: await paperRevision(r01ExerciseId), durationMinutes: 45 },
        t0,
      );
      if (!started.ok || started.state.status !== "active") throw new Error("Expected active start");
      const attemptId = started.state.attempt.attemptId;

      // Part 2 partial save conflict: assign B to Q6, then attempt B on Q7.
      const saveQ6 = await saveTimedAttemptAnswers(
        admin,
        { attemptId, userId: studentAId, responses: [{ exerciseItemId: q6Id, optionId: "opt-b" }] },
        new Date(t0.getTime() + 10_000),
      );
      expect(saveQ6).toMatchObject({ ok: true, status: "saved" });

      const staleQ6 = await saveTimedAttemptAnswers(admin, {
        attemptId, userId: studentAId,
        responses: [{ exerciseItemId: q6Id, optionId: "opt-c", expected: {} }],
      }, new Date(t0.getTime() + 11_000));
      expect(staleQ6).toMatchObject({
        ok: false, conflict: true, answers: { [q6Id]: { optionId: "opt-b" } },
      });
      expect(await saveTimedAttemptAnswers(admin, {
        attemptId, userId: studentAId,
        responses: [{ exerciseItemId: q6Id, optionId: "opt-b", expected: {} }],
      }, new Date(t0.getTime() + 12_000))).toMatchObject({ ok: true, status: "saved" });

      const conflictQ7 = await saveTimedAttemptAnswers(
        admin,
        { attemptId, userId: studentAId, responses: [{ exerciseItemId: q7Id, optionId: "opt-b" }] },
        new Date(t0.getTime() + 20_000),
      );
      expect(conflictQ7).toMatchObject({
        ok: false,
        conflict: true,
        answers: { [q6Id]: { optionId: "opt-b" } },
      });

      // Clearing Q6 persists across reload and frees opt-b for Q7.
      const clearQ6 = await saveTimedAttemptAnswers(
        admin,
        { attemptId, userId: studentAId, responses: [{ exerciseItemId: q6Id }] },
        new Date(t0.getTime() + 30_000),
      );
      expect(clearQ6).toMatchObject({ ok: true, status: "saved" });

      const reloaded = await loadActiveTimedAttempt(
        admin,
        { userId: studentAId, exerciseId: r01ExerciseId, expectedRevision: await paperRevision(r01ExerciseId) },
        new Date(t0.getTime() + 35_000),
      );
      expect(reloaded.status).toBe("active");
      if (reloaded.status === "active") {
        expect(reloaded.attempt.answers[q6Id]?.optionId).toBeUndefined();
      }

      const saveQ7Now = await saveTimedAttemptAnswers(
        admin,
        { attemptId, userId: studentAId, responses: [{ exerciseItemId: q7Id, optionId: "opt-b" }] },
        new Date(t0.getTime() + 40_000),
      );
      expect(saveQ7Now).toMatchObject({ ok: true, status: "saved" });

      // Part 2 concurrent saves: only one of two competing saves for opt-e succeeds.
      const clearQ7 = await saveTimedAttemptAnswers(
        admin,
        { attemptId, userId: studentAId, responses: [{ exerciseItemId: q7Id }] },
        new Date(t0.getTime() + 45_000),
      );
      expect(clearQ7).toMatchObject({ ok: true, status: "saved" });

      const [p2c1, p2c2] = await Promise.all([
        saveTimedAttemptAnswers(
          admin,
          { attemptId, userId: studentAId, responses: [{ exerciseItemId: q6Id, optionId: "opt-e" }] },
          new Date(t0.getTime() + 46_000),
        ),
        saveTimedAttemptAnswers(
          admin,
          { attemptId, userId: studentAId, responses: [{ exerciseItemId: q7Id, optionId: "opt-e" }] },
          new Date(t0.getTime() + 46_000),
        ),
      ]);
      expect([p2c1, p2c2].filter((res) => res.ok && res.status === "saved")).toHaveLength(1);
      expect([p2c1, p2c2].filter((res) => !res.ok && res.conflict)).toHaveLength(1);

      // Part 4 partial save conflict: assign opt-a to Q16, then reject opt-a on Q17.
      const saveQ16 = await saveTimedAttemptAnswers(
        admin,
        { attemptId, userId: studentAId, responses: [{ exerciseItemId: q16Id, optionId: "opt-a" }] },
        new Date(t0.getTime() + 48_000),
      );
      expect(saveQ16).toMatchObject({ ok: true, status: "saved" });

      const conflictQ17 = await saveTimedAttemptAnswers(
        admin,
        { attemptId, userId: studentAId, responses: [{ exerciseItemId: q17Id, optionId: "opt-a" }] },
        new Date(t0.getTime() + 49_000),
      );
      expect(conflictQ17).toMatchObject({
        ok: false,
        conflict: true,
        answers: expect.objectContaining({ [q16Id]: { optionId: "opt-a" } }),
      });

      // Part 4 concurrent saves: only one of two competing saves for opt-d succeeds.
      const [c1, c2] = await Promise.all([
        saveTimedAttemptAnswers(
          admin,
          { attemptId, userId: studentAId, responses: [{ exerciseItemId: q16Id, optionId: "opt-d" }] },
          new Date(t0.getTime() + 50_000),
        ),
        saveTimedAttemptAnswers(
          admin,
          { attemptId, userId: studentAId, responses: [{ exerciseItemId: q17Id, optionId: "opt-d" }] },
          new Date(t0.getTime() + 50_000),
        ),
      ]);
      const okCount = [c1, c2].filter((res) => res.ok && res.status === "saved").length;
      const conflictCount = [c1, c2].filter((res) => !res.ok && res.conflict).length;
      expect(okCount).toBe(1);
      expect(conflictCount).toBe(1);

      // Atomic swap in Part 4 succeeds.
      const setupSwap = await saveTimedAttemptAnswers(
        admin,
        {
          attemptId,
          userId: studentAId,
          responses: [
            { exerciseItemId: q16Id, optionId: "opt-d" },
            { exerciseItemId: q17Id, optionId: "opt-f" },
          ],
        },
        new Date(t0.getTime() + 60_000),
      );
      expect(setupSwap).toMatchObject({ ok: true, status: "saved" });

      const swapped = await saveTimedAttemptAnswers(
        admin,
        {
          attemptId,
          userId: studentAId,
          responses: [
            { exerciseItemId: q16Id, optionId: "opt-f" },
            { exerciseItemId: q17Id, optionId: "opt-d" },
          ],
        },
        new Date(t0.getTime() + 70_000),
      );
      expect(swapped).toMatchObject({ ok: true, status: "saved" });

      // commit_timed_attempt_finalization rejects a newly introduced duplicate in Part 4.
      const [{ data: itemsSnap }, { data: keysSnap }, { data: latestRow }] = await Promise.all([
        admin.from("exercise_items").select("id, item_kind").eq("exercise_id", r01ExerciseId).order("position").order("id"),
        admin.from("answer_keys").select("exercise_item_id, answer, scoring_config, exercise_items!inner(exercise_id)").eq("exercise_items.exercise_id", r01ExerciseId),
        admin.from("attempt_answers").select("answered_at").eq("attempt_id", attemptId).order("answered_at", { ascending: false }).limit(1).maybeSingle(),
      ]);
      const keyMapSnap = new Map((keysSnap ?? []).map((k) => [k.exercise_item_id, k]));
      const expectedSnap = (itemsSnap ?? []).map((i) => ({
        id: i.id,
        kind: i.item_kind,
        answer: keyMapSnap.get(i.id)?.answer ?? null,
        config: keyMapSnap.get(i.id)?.scoring_config ?? null,
      }));
      const badFinal = await admin.rpc("commit_timed_attempt_finalization", {
        p_attempt_id: attemptId,
        p_user_id: studentAId,
        p_expected: expectedSnap,
        p_answers: [
          { exercise_item_id: q16Id, response: { optionId: "opt-d" }, answered_at: t0.toISOString(), score: 1, is_correct: true },
          { exercise_item_id: q17Id, response: { optionId: "opt-d" }, answered_at: t0.toISOString(), score: 0, is_correct: false },
        ],
        p_score: 1,
        p_max_score: 32,
        p_result: { ok: true, attemptId, finalizationReason: "manual", score: 1, maxScore: 32, answeredCount: 2, unansweredCount: 30, items: [] },
        p_finalization_reason: "manual",
        p_expected_latest_save: latestRow?.answered_at ?? undefined,
        p_now: new Date(t0.getTime() + 75_000).toISOString(),
      });
      expect(badFinal.error?.message).toContain("duplicate option in unique reading bank");

      // Manual finalizeTimedAttempt with a conflicting duplicate returns accepted server answers and leaves the attempt open.
      const manualConflict = await finalizeTimedAttempt(
        admin,
        {
          attemptId,
          userId: studentAId,
          reason: "manual",
          responses: [{ exerciseItemId: q17Id, optionId: "opt-f" }],
        },
        new Date(t0.getTime() + 76_000),
      );
      expect(manualConflict).toMatchObject({
        ok: false,
        conflict: true,
        answers: expect.objectContaining({
          [q16Id]: { optionId: "opt-f" },
          [q17Id]: { optionId: "opt-d" },
        }),
      });
      const { data: unsubmittedAttempt } = await admin
        .from("attempts")
        .select("submitted_at")
        .eq("id", attemptId)
        .single();
      expect(unsubmittedAttempt?.submitted_at).toBeNull();

      // Legacy duplicate recovery: seed a duplicate in Q6 & Q7, then save Q1, replace Q7, and clear Q6.
      await admin.from("attempt_answers").upsert(
        [
          { attempt_id: attemptId, exercise_item_id: q6Id, response: { optionId: "opt-a" } },
          { attempt_id: attemptId, exercise_item_id: q7Id, response: { optionId: "opt-a" } },
        ],
        { onConflict: "attempt_id,exercise_item_id" },
      );

      const saveUnrelated = await saveTimedAttemptAnswers(
        admin,
        { attemptId, userId: studentAId, responses: [{ exerciseItemId: q1Id, optionId: "opt-a" }] },
        new Date(t0.getTime() + 80_000),
      );
      expect(saveUnrelated).toMatchObject({ ok: true, status: "saved" });

      const replaceLegacy = await saveTimedAttemptAnswers(
        admin,
        { attemptId, userId: studentAId, responses: [{ exerciseItemId: q7Id, optionId: "opt-h" }] },
        new Date(t0.getTime() + 90_000),
      );
      expect(replaceLegacy).toMatchObject({ ok: true, status: "saved" });

      const finalized = await finalizeTimedAttempt(
        admin,
        { attemptId, userId: studentAId, reason: "manual" },
        new Date(t0.getTime() + 100_000),
      );
      expect(finalized).toMatchObject({ ok: true });

      const launch = {
        userId: studentAId,
        exerciseId: r01ExerciseId,
        expectedRevision: await paperRevision(r01ExerciseId),
        durationMinutes: 1,
        resolveReadingMode: async () => "digital" as const,
      };
      const [digital, otherTab] = await Promise.all([
        startTimedAttempt(admin, launch, t0),
        startTimedAttempt(admin, launch, t0),
      ]);
      expect(otherTab).toEqual(digital);
      if (!digital.ok || digital.state.status !== "active") throw new Error("Expected digital attempt");
      const digitalId = digital.state.attempt.attemptId;
      const deadline = new Date(t0.getTime() + 60_000);
      const late = new Date(deadline.getTime() + 1);
      const owner = { attemptId: digitalId, userId: studentAId };
      expect(digital.state.attempt).toMatchObject({
        digitalReading: true, expired: false, expiresAt: expect.any(String),
      });
      expect(Date.parse(digital.state.attempt.expiresAt!)).toBe(deadline.getTime());
      const { data: stored } = await admin.from("attempts").select("metadata").eq("id", digitalId).single();
      expect(stored?.metadata).toMatchObject({ runner: "timed_test", digitalReading: true });
      const { data: tampered } = await studentClient.from("attempts")
        .update({ metadata: { runner: "timed_test", digitalReading: false } })
        .eq("id", digitalId).select("id");
      expect(tampered ?? []).toHaveLength(0);

      expect(await saveTimedAttemptAnswers(admin, {
        ...owner, responses: [{ exerciseItemId: q1Id, optionId: "opt-a" }],
      }, new Date(deadline.getTime() - 1))).toMatchObject({ ok: true, status: "saved" });
      const answers = { [q1Id]: { optionId: "opt-a" } };
      const lateResponses = [{ exerciseItemId: q1Id, optionId: "opt-b" }];
      expect(await saveTimedAttemptAnswers(admin, {
        ...owner, responses: [],
      }, deadline)).toEqual({ ok: true, status: "expired", answers });
      expect(await saveTimedAttemptAnswers(admin, {
        ...owner, responses: lateResponses,
      }, deadline)).toEqual({ ok: true, status: "expired", answers });
      expect(await saveTimedAttemptAnswers(admin, {
        ...owner, responses: lateResponses,
      }, late)).toEqual({ ok: true, status: "expired", answers });
      expect(await finalizeTimedAttempt(admin, {
        ...owner, reason: "expired",
      }, late)).toMatchObject({ ok: false });

      const locked = await loadActiveTimedAttempt(admin, launch, deadline);
      expect(locked).toMatchObject({
        status: "active",
        attempt: { attemptId: digitalId, digitalReading: true, expired: true, answers },
      });
      const afterRollback = await startTimedAttempt(admin, {
        ...launch, resolveReadingMode: async () => "generic", durationMinutes: null,
      }, deadline);
      expect(afterRollback).toEqual({ ok: true, state: locked });
      const { data: pending } = await admin.from("attempts")
        .select("submitted_at, score, review_unlocked").eq("id", digitalId).single();
      expect(pending).toEqual({ submitted_at: null, score: null, review_unlocked: false });

      const submit = () => finalizeTimedAttempt(admin, {
        ...owner, reason: "manual", responses: lateResponses,
      }, deadline);
      const [result, retry] = await Promise.all([submit(), submit()]);
      expect(result).toMatchObject({
        ok: true, digitalReading: true, finalizationReason: "expired",
        answeredCount: 1, unansweredCount: 31, score: 1, maxScore: 32,
      });
      expect(retry).toEqual(result);
      expect(await submit()).toEqual(result);

      // Unified start_timed_attempt must reject enabling both digital modes simultaneously.
      const mutuallyExclusive = await admin.rpc("start_timed_attempt", {
        p_user_id: studentAId,
        p_exercise_id: r01ExerciseId,
        p_assignment_id: null as unknown as string,
        p_duration_minutes: 5,
        p_expected_revision: await paperRevision(r01ExerciseId),
        p_digital_reading: true,
        p_digital_listening: true,
      });
      expect(mutuallyExclusive.error?.message).toContain("cannot enable both digital Reading and digital Listening");

      // A rollout must not upgrade an existing generic attempt on the same paper.
      const prior = await startTimedAttempt(admin, {
        ...launch, resolveReadingMode: async () => "generic",
      }, t0);
      expect(prior).toMatchObject({ ok: true, state: { attempt: { digitalReading: false } } });
      expect(await startTimedAttempt(admin, launch, deadline)).toMatchObject({
        ok: true, state: { status: "active", attempt: { expired: false, digitalReading: false } },
      });
      expect(await startTimedAttempt(admin, launch, late)).toMatchObject({
        ok: true, state: { status: "expired_finalized", result: { finalizationReason: "expired" } },
      });
    } finally {
      await admin.from("exercises").delete().eq("id", r01ExerciseId);
    }
  });

  it("permits option reuse on generic non-B1 reading matching exercises", async () => {
    const genericMatching: StructuredExerciseImport = {
      courseSlug,
      skillCode: "READING",
      exerciseType: "reading_test",
      slug: `int-generic-match-${stamp}`,
      title: "Generic Matching Reading",
      instructions: "Match items (reuse allowed).",
      difficulty: "B1",
      contentVersion: "1.0.0",
      settings: { defaultDurationMinutes: 20, maxDurationMinutes: 60, readingLayout: "generic" },
      source: { provider: "original", sourceUrl: null, permissionStatus: "owned" },
      parts: [
        {
          partKey: "part-1",
          position: 1,
          title: "Matching",
          instructions: "Reuse allowed.",
          stimulus: {
            kind: "option_bank",
            heading: "Categories",
            options: [
              { id: "cat-a", label: "A", text: "Category A" },
              { id: "cat-b", label: "B", text: "Category B" },
            ],
          },
          metadata: { uniqueOptions: false },
        },
      ],
      items: [
        {
          stableKey: "gm-1",
          partKey: "part-1",
          position: 1,
          itemKind: "question",
          content: { kind: "matching", stem: "Item 1" },
          answerKey: { answer: { correctOptionId: "cat-a" }, scoringConfig: { mode: "exact_option" } },
        },
        {
          stableKey: "gm-2",
          partKey: "part-1",
          position: 2,
          itemKind: "question",
          content: { kind: "matching", stem: "Item 2" },
          answerKey: { answer: { correctOptionId: "cat-a" }, scoringConfig: { mode: "exact_option" } },
        },
      ],
    };

    const imported = await importExerciseDraft(admin, genericMatching, { id: teacherId, role: "teacher" });
    const genericId = imported.exerciseId;
    await publishExercise(admin, genericId, { id: teacherId, role: "teacher" });
    try {
      const { data: gItems } = await admin
        .from("exercise_items")
        .select("id, stable_key")
        .eq("exercise_id", genericId);
      const gm1 = gItems!.find((i) => i.stable_key === "gm-1")!.id;
      const gm2 = gItems!.find((i) => i.stable_key === "gm-2")!.id;

      const t0 = new Date("2026-11-28T13:00:00.000Z");
      const started = await startTimedAttempt(
        admin,
        { userId: studentAId, exerciseId: genericId, expectedRevision: await paperRevision(genericId), durationMinutes: 20 },
        t0,
      );
      if (!started.ok || started.state.status !== "active") throw new Error("Expected active start");
      const attemptId = started.state.attempt.attemptId;

      const saveBoth = await saveTimedAttemptAnswers(
        admin,
        {
          attemptId,
          userId: studentAId,
          responses: [
            { exerciseItemId: gm1, optionId: "cat-a" },
            { exerciseItemId: gm2, optionId: "cat-a" },
          ],
        },
        new Date(t0.getTime() + 5_000),
      );
      expect(saveBoth).toMatchObject({ ok: true, status: "saved" });

      const finalized = await finalizeTimedAttempt(
        admin,
        { attemptId, userId: studentAId, reason: "manual" },
        new Date(t0.getTime() + 10_000),
      );
      expect(finalized).toMatchObject({ ok: true, score: 2, maxScore: 2 });
    } finally {
      await admin.from("exercises").delete().eq("id", genericId);
    }
  });

  it("recovers cleanly from content_revision bumps on active and expired-pending timed attempts", async () => {
    const fixturePath = join(
      process.cwd(),
      "src",
      "features",
      "exercises",
      "contracts",
      "fixtures",
      "reading-test.example.json",
    );
    const fixture = JSON.parse(readFileSync(fixturePath, "utf8")) as StructuredExerciseImport;
    fixture.courseSlug = courseSlug;
    fixture.slug = `int-superseded-${stamp}`;

    const imported = await importExerciseDraft(admin, fixture, { id: teacherId, role: "teacher" });
    const disposableId = imported.exerciseId;
    await publishExercise(admin, disposableId, { id: teacherId, role: "teacher" });

    try {
      const { data: items } = await admin
        .from("exercise_items")
        .select("id, stable_key")
        .eq("exercise_id", disposableId);
      const q1Id = items!.find((i) => i.stable_key === "r-q1")!.id;

      // 1. Active attempt becomes superseded when content_revision increases.
      const t0 = new Date("2026-12-12T10:00:00.000Z");
      const started1 = await startTimedAttempt(
        admin,
        { userId: studentAId, exerciseId: disposableId, expectedRevision: await paperRevision(disposableId), durationMinutes: 15 },
        t0,
      );
      if (!started1.ok || started1.state.status !== "active") throw new Error("Expected active start");
      const attempt1Id = started1.state.attempt.attemptId;

      const saved1 = await saveTimedAttemptAnswers(
        admin,
        { attemptId: attempt1Id, userId: studentAId, responses: [{ exerciseItemId: q1Id, optionId: "opt-b" }] },
        new Date(t0.getTime() + 5_000),
      );
      expect(saved1).toMatchObject({ ok: true, status: "saved" });

      const previousRevision = await paperRevision(disposableId);
      const bump1 = await admin
        .from("exercises")
        .update({ content_revision: previousRevision + 1, settings: { maxDurationMinutes: 30 } })
        .eq("id", disposableId);
      expect(bump1.error).toBeNull();

      // Publication landed after the server validated the old 60-minute choice.
      const startArgs = {
        p_user_id: studentAId,
        p_exercise_id: disposableId,
        p_assignment_id: null as unknown as string,
        p_duration_minutes: 60,
      };
      const raced = await admin.rpc("start_timed_attempt", {
        ...startArgs,
        p_expected_revision: previousRevision,
      });
      expect(raced.error).toBeNull();
      expect(raced.data).toEqual({ status: "superseded" });
      // Older callers must also respect the new cap during rollout.
      const overLimit = await admin.rpc("start_timed_attempt", startArgs);
      expect(overLimit.error?.message).toContain("invalid test duration");
      const drafts = await admin.from("attempts").select("id").eq("exercise_id", disposableId);
      expect(drafts.data).toEqual([{ id: attempt1Id }]);

      const staleStart = await startTimedAttempt(
        admin,
        { userId: studentAId, exerciseId: disposableId, expectedRevision: previousRevision, durationMinutes: 15 },
        new Date(t0.getTime() + 9_000),
      );
      expect(staleStart).toMatchObject({ ok: false, superseded: true });

      const loadedSuperseded = await loadActiveTimedAttempt(
        admin,
        { userId: studentAId, exerciseId: disposableId, expectedRevision: await paperRevision(disposableId) },
        new Date(t0.getTime() + 10_000),
      );
      expect(loadedSuperseded).toEqual({
        status: "setup",
        notice: expect.stringMatching(/updated/i),
      });

      const saveSuperseded = await saveTimedAttemptAnswers(
        admin,
        { attemptId: attempt1Id, userId: studentAId, responses: [{ exerciseItemId: q1Id, optionId: "opt-a" }] },
        new Date(t0.getTime() + 11_000),
      );
      expect(saveSuperseded).toEqual({
        ok: false,
        superseded: true,
        error: expect.stringMatching(/updated/i),
      });

      const finalizeSuperseded = await finalizeTimedAttempt(
        admin,
        { attemptId: attempt1Id, userId: studentAId, reason: "manual" },
        new Date(t0.getTime() + 12_000),
      );
      expect(finalizeSuperseded).toEqual({
        ok: false,
        superseded: true,
        error: expect.stringMatching(/updated/i),
      });

      // Even if commit_timed_attempt_finalization is called directly with matching item keys after an
      // in-place revision bump, the RPC rejects it as superseded and leaves the attempt open.
      const [{ data: itemsSnap }, { data: keysSnap }, { data: latestRow }] = await Promise.all([
        admin.from("exercise_items").select("id, item_kind").eq("exercise_id", disposableId).order("position").order("id"),
        admin.from("answer_keys").select("exercise_item_id, answer, scoring_config, exercise_items!inner(exercise_id)").eq("exercise_items.exercise_id", disposableId),
        admin.from("attempt_answers").select("answered_at").eq("attempt_id", attempt1Id).order("answered_at", { ascending: false }).limit(1).maybeSingle(),
      ]);
      const keyMapSnap = new Map((keysSnap ?? []).map((k) => [k.exercise_item_id, k]));
      const expectedSnap = (itemsSnap ?? []).map((i) => ({
        id: i.id,
        kind: i.item_kind,
        answer: keyMapSnap.get(i.id)?.answer ?? null,
        config: keyMapSnap.get(i.id)?.scoring_config ?? null,
      }));
      const commitSuperseded = await admin.rpc("commit_timed_attempt_finalization", {
        p_attempt_id: attempt1Id,
        p_user_id: studentAId,
        p_expected: expectedSnap,
        p_answers: [
          { exercise_item_id: q1Id, response: { optionId: "opt-b" }, answered_at: t0.toISOString(), score: 1, is_correct: true },
        ],
        p_score: 1,
        p_max_score: 3,
        p_result: { ok: true, attemptId: attempt1Id, finalizationReason: "manual", score: 1, maxScore: 3, answeredCount: 1, unansweredCount: 2, items: [] },
        p_finalization_reason: "manual",
        p_expected_latest_save: latestRow?.answered_at ?? undefined,
        p_now: new Date(t0.getTime() + 13_000).toISOString(),
      });
      expect(commitSuperseded.error).toBeNull();
      expect(commitSuperseded.data).toEqual({ status: "superseded", attemptId: attempt1Id });
      const { data: openAttempt1 } = await admin.from("attempts").select("submitted_at").eq("id", attempt1Id).single();
      expect(openAttempt1?.submitted_at).toBeNull();

      // Starting a new attempt deletes the obsolete unsubmitted attempt and creates a fresh one.
      const restarted = await startTimedAttempt(
        admin,
        { userId: studentAId, exerciseId: disposableId, expectedRevision: await paperRevision(disposableId), durationMinutes: 15 },
        new Date(t0.getTime() + 15_000),
      );
      expect(restarted.ok).toBe(true);
      if (!restarted.ok || restarted.state.status !== "active") throw new Error("Expected fresh active start");
      const attempt2Id = restarted.state.attempt.attemptId;
      const staleResume = await loadActiveTimedAttempt(admin, {
        userId: studentAId,
        exerciseId: disposableId,
        expectedRevision: previousRevision,
      }, new Date(t0.getTime() + 16_000));
      expect(staleResume.status).toBe("setup");
      expect(attempt2Id).not.toBe(attempt1Id);

      const { data: deletedOld } = await admin.from("attempts").select("id").eq("id", attempt1Id).maybeSingle();
      expect(deletedOld).toBeNull();

      const commitDeleted = await admin.rpc("commit_timed_attempt_finalization", {
        p_attempt_id: attempt1Id,
        p_user_id: studentAId,
        p_expected: expectedSnap,
        p_answers: [],
        p_score: 0,
        p_max_score: 3,
        p_result: { ok: true, attemptId: attempt1Id, finalizationReason: "manual", score: 0, maxScore: 3, answeredCount: 0, unansweredCount: 3, items: [] },
        p_finalization_reason: "manual",
        p_now: new Date(t0.getTime() + 16_000).toISOString(),
      });
      expect(commitDeleted.error).toBeNull();
      expect(commitDeleted.data).toEqual({ status: "attempt_unavailable", attemptId: attempt1Id });

      const saveDeletedRpc = await admin.rpc("save_timed_attempt_answers", {
        p_attempt_id: attempt1Id,
        p_user_id: studentAId,
        p_answers: [{ exerciseItemId: q1Id, response: { optionId: "opt-a" } }],
        p_now: new Date(t0.getTime() + 16_000).toISOString(),
      });
      expect(saveDeletedRpc.error).toBeNull();
      expect(saveDeletedRpc.data).toEqual({ status: "attempt_unavailable", attemptId: attempt1Id });

      // The old tab can still be saving or ticking past its deadline after replacement.
      const staleAttempt = { attemptId: attempt1Id, userId: studentAId };
      expect(await saveTimedAttemptAnswers(admin, {
        ...staleAttempt,
        responses: [{ exerciseItemId: q1Id, optionId: "opt-a" }],
      })).toMatchObject({ ok: false, superseded: true });
      expect(await finalizeTimedAttempt(admin, {
        ...staleAttempt,
        reason: "expired",
      })).toMatchObject({ ok: false, superseded: true });

      // 2. Expired-pending obsolete attempt also recovers cleanly on restart after a second bump.
      const { data: exMid } = await admin
        .from("exercises")
        .select("content_revision")
        .eq("id", disposableId)
        .single();
      const bump2 = await admin
        .from("exercises")
        .update({ content_revision: (exMid?.content_revision ?? 2) + 1 })
        .eq("id", disposableId);
      expect(bump2.error).toBeNull();

      const pastAttempt2Expiry = new Date(t0.getTime() + 30 * 60_000);
      const restartedAfterExpiry = await startTimedAttempt(
        admin,
        { userId: studentAId, exerciseId: disposableId, expectedRevision: await paperRevision(disposableId), durationMinutes: 15 },
        pastAttempt2Expiry,
      );
      expect(restartedAfterExpiry.ok).toBe(true);
      if (!restartedAfterExpiry.ok || restartedAfterExpiry.state.status !== "active") {
        throw new Error("Expected fresh active start after expired-pending supersede");
      }
      const attempt3Id = restartedAfterExpiry.state.attempt.attemptId;
      expect(attempt3Id).not.toBe(attempt2Id);

      const saveFresh = await saveTimedAttemptAnswers(
        admin,
        { attemptId: attempt3Id, userId: studentAId, responses: [{ exerciseItemId: q1Id, optionId: "opt-b" }] },
        new Date(pastAttempt2Expiry.getTime() + 5_000),
      );
      expect(saveFresh).toMatchObject({ ok: true, status: "saved" });

      const finalizedFresh = await finalizeTimedAttempt(
        admin,
        { attemptId: attempt3Id, userId: studentAId, reason: "manual" },
        new Date(pastAttempt2Expiry.getTime() + 10_000),
      );
      expect(finalizedFresh).toMatchObject({ ok: true, attemptId: attempt3Id, score: 1, maxScore: 3 });
    } finally {
      await admin.from("exercises").delete().eq("id", disposableId);
    }
  });
});

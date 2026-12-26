import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { importExerciseDraft } from "@/features/content/import-exercise";
import type { StructuredExerciseImport } from "@/features/exercises/contracts/types";
import {
  claimListeningOwnership,
  lockListeningAttempt,
  saveListeningAnswers,
  saveListeningCheckpoint,
} from "@/features/exercises/listening/lifecycle";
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

describe.skipIf(!runIntegration)("digital Listening checkpoints, lock, RLS, and submission", () => {
  const admin = createClient<Database>(url!, serviceKey!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const stamp = randomUUID();
  const courseSlug = `int-listening-${stamp}`;
  const exerciseSlug = `int-l01-${stamp}`;
  const password = "int-listening-password-1";

  let teacherId = "";
  let studentAId = "";
  let studentBId = "";
  let studentAEmail = "";
  let studentBEmail = "";
  let courseId = "";
  let skillId = "";
  let createdSkill = false;
  let exerciseId = "";
  let revision = 1;
  const mediaAssetIds: string[] = [];
  const createdAllAssetIds: string[] = [];
  const itemIdsByKey = new Map<string, string>();

  beforeAll(async () => {
    const tRes = await admin.auth.admin.createUser({
      email: `e2e-int-lt-${stamp}@example.com`,
      password,
      email_confirm: true,
    });
    if (tRes.error || !tRes.data.user) throw tRes.error ?? new Error("No teacher");
    teacherId = tRes.data.user.id;
    await admin.from("profiles").update({ role: "teacher" }).eq("id", teacherId);

    studentAEmail = `e2e-int-la-${stamp}@example.com`;
    const aRes = await admin.auth.admin.createUser({
      email: studentAEmail,
      password,
      email_confirm: true,
    });
    if (aRes.error || !aRes.data.user) throw aRes.error ?? new Error("No student A");
    studentAId = aRes.data.user.id;

    studentBEmail = `e2e-int-lb-${stamp}@example.com`;
    const bRes = await admin.auth.admin.createUser({
      email: studentBEmail,
      password,
      email_confirm: true,
    });
    if (bRes.error || !bRes.data.user) throw bRes.error ?? new Error("No student B");
    studentBId = bRes.data.user.id;

    const course = await admin
      .from("courses")
      .insert({ slug: courseSlug, name: "Integration Listening Course", is_published: true })
      .select("id")
      .single();
    if (course.error) throw course.error;
    courseId = course.data.id;

    const existingSkill = await admin.from("skills").select("id").eq("code", "LISTENING").maybeSingle();
    if (existingSkill.data) {
      skillId = existingSkill.data.id;
    } else {
      const created = await admin.from("skills").insert({ code: "LISTENING", name: "Listening" }).select("id").single();
      if (created.error) throw created.error;
      skillId = created.data.id;
      createdSkill = true;
    }
    await admin.from("course_skills").insert({ course_id: courseId, skill_id: skillId });
    await admin.from("teacher_courses").insert({ teacher_id: teacherId, course_id: courseId });
    await admin.from("enrollments").insert([
      { user_id: studentAId, course_id: courseId, status: "active" },
      { user_id: studentBId, course_id: courseId, status: "active" },
    ]);

    const paper = JSON.parse(
      readFileSync(join(process.cwd(), "content", "b1-preliminary", "listening", "listening-test-01.json"), "utf8"),
    ) as StructuredExerciseImport;
    paper.courseSlug = courseSlug;
    paper.slug = exerciseSlug;

    const assetRows: Array<{
      object_key: string;
      mime_type: string;
      asset_kind: "audio" | "image";
      size_bytes: number;
      duration_ms: number | null;
      upload_state: "ready";
      created_by: string;
    }> = [];

    const audioKeys: string[] = [];
    for (const part of paper.parts) {
      const key = `courses/${courseSlug}/LISTENING/${exerciseSlug}/audio/${randomUUID()}.mp3`;
      part.audioObjectKey = key;
      audioKeys.push(key);
      assetRows.push({
        object_key: key,
        mime_type: "audio/mpeg",
        asset_kind: "audio",
        size_bytes: 100000,
        duration_ms: 500_000,
        upload_state: "ready",
        created_by: teacherId,
      });
    }

    for (const item of paper.items) {
      if (item.content.kind === "single_choice") {
        for (const opt of item.content.options) {
          if (opt.imageObjectKey) {
            const key = `courses/${courseSlug}/LISTENING/${exerciseSlug}/images/${randomUUID()}.png`;
            opt.imageObjectKey = key;
            assetRows.push({
              object_key: key,
              mime_type: "image/png",
              asset_kind: "image",
              size_bytes: 100,
              duration_ms: null,
              upload_state: "ready",
              created_by: teacherId,
            });
          }
        }
      }
    }

    const inserted = await admin.from("media_assets").insert(assetRows).select("id, object_key");
    if (inserted.error) throw inserted.error;
    for (const row of inserted.data ?? []) {
      createdAllAssetIds.push(row.id);
    }
    const idByKey = new Map((inserted.data ?? []).map((r) => [r.object_key, r.id]));
    for (const key of audioKeys) {
      mediaAssetIds.push(idByKey.get(key)!);
    }

    const imported = await importExerciseDraft(admin, paper, { id: teacherId, role: "teacher" });
    exerciseId = imported.exerciseId;
    await admin.from("exercises").update({ is_published: true }).eq("id", exerciseId);

    const { data: ex } = await admin.from("exercises").select("content_revision").eq("id", exerciseId).single();
    revision = ex?.content_revision ?? 1;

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
    if (createdAllAssetIds.length) await admin.from("media_assets").delete().in("id", createdAllAssetIds);
    if (courseId) await admin.from("courses").delete().eq("id", courseId);
    if (createdSkill && skillId) await admin.from("skills").delete().eq("id", skillId);
    for (const uid of [studentAId, studentBId, teacherId].filter(Boolean)) {
      await admin.auth.admin.deleteUser(uid);
    }
  });

  it("enforces checkpoint RLS, tab ownership, plausible progress, post-30-minute saves, atomic lock, central eligibility, and 7/6/6/6 grading", async () => {
    const q1Id = itemIdsByKey.get("l01-q01")!;
    const q14Id = itemIdsByKey.get("l01-q14")!;
    const q18Id = itemIdsByKey.get("l01-q18")!;
    const t0 = new Date("2026-12-26T10:00:00.000Z");
    const prevAllowlist = process.env.DIGITAL_LISTENING_SLUGS;
    process.env.DIGITAL_LISTENING_SLUGS = exerciseSlug;

    try {
      // Legacy start without explicit resolver still enforces digital Listening when allowlisted.
      const legacyBlocked = await startTimedAttempt(
        admin,
        {
          userId: studentBId,
          exerciseId,
          expectedRevision: revision,
          durationMinutes: 30,
          legacyOnly: true,
        },
        t0,
      );
      expect(legacyBlocked).toMatchObject({ ok: false, superseded: true });

      const centralStart = await startTimedAttempt(
        admin,
        {
          userId: studentBId,
          exerciseId,
          expectedRevision: revision,
          durationMinutes: 30,
          ownerId: "central-tab",
        },
        t0,
      );
      expect(centralStart.ok).toBe(true);
      if (!centralStart.ok || centralStart.state.status !== "active") {
        throw new Error("Expected active central start");
      }
      expect(centralStart.state.attempt.digitalListening).toBe(true);
      expect(centralStart.state.attempt.expiresAt).toBeNull();
      expect(centralStart.state.attempt.durationMinutes).toBeNull();
      await admin.from("attempts").delete().eq("id", centralStart.state.attempt.attemptId);

      const startConfig = {
        userId: studentAId,
        exerciseId,
        expectedRevision: revision,
        durationMinutes: null,
        ownerId: "tab-1",
      };

      // Duplicate concurrent start creates only one attempt and checkpoint.
      const [s1, s2] = await Promise.all([
        startTimedAttempt(admin, startConfig, t0),
        startTimedAttempt(admin, startConfig, t0),
      ]);
      expect(s1.ok).toBe(true);
      expect(s2.ok).toBe(true);
      if (!s1.ok || s1.state.status !== "active" || !s2.ok || s2.state.status !== "active") {
        throw new Error("Expected active start");
      }
      expect(s2.state.attempt.attemptId).toBe(s1.state.attempt.attemptId);
      expect(s1.state.attempt.digitalListening).toBe(true);
      expect(s1.state.attempt.expiresAt).toBeNull();
      expect(s1.state.attempt.durationMinutes).toBeNull();

      const attemptId = s1.state.attempt.attemptId;

      // RLS: anon sees nothing and cannot write; student B sees nothing and cannot write; student A can read only own.
      const anonClient = createClient<Database>(url!, anonKey!, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const anonRead = await anonClient.from("listening_attempt_checkpoints").select("*");
      expect(anonRead.error).not.toBeNull();

      const studentAClient = createClient<Database>(url!, anonKey!, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const signInA = await studentAClient.auth.signInWithPassword({ email: studentAEmail, password });
      expect(signInA.error).toBeNull();
      expect(signInA.data.user?.id).toBe(studentAId);
      const aRead = await studentAClient
        .from("listening_attempt_checkpoints")
        .select("attempt_id, phase")
        .eq("attempt_id", attemptId);
      expect(aRead.error).toBeNull();
      expect(aRead.data).toHaveLength(1);

      const aDirectUpdate = await studentAClient
        .from("listening_attempt_checkpoints")
        .update({ phase: "locked" })
        .eq("attempt_id", attemptId);
      expect(aDirectUpdate.error).not.toBeNull();

      const studentBClient = createClient<Database>(url!, anonKey!, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const signInB = await studentBClient.auth.signInWithPassword({ email: studentBEmail, password });
      expect(signInB.error).toBeNull();
      expect(signInB.data.user?.id).toBe(studentBId);
      const bRead = await studentBClient
        .from("listening_attempt_checkpoints")
        .select("attempt_id")
        .eq("attempt_id", attemptId);
      expect(bRead.error).toBeNull();
      expect(bRead.data).toEqual([]);

      const bDirectUpdate = await studentBClient
        .from("listening_attempt_checkpoints")
        .update({ phase: "locked" })
        .eq("attempt_id", attemptId);
      expect(bDirectUpdate.error).not.toBeNull();

      // Direct early finalization before lock is rejected.
      const earlyFinalize = await finalizeTimedAttempt(
        admin,
        { attemptId, userId: studentAId, reason: "manual" },
        new Date(t0.getTime() + 60_000),
      );
      expect(earlyFinalize.ok).toBe(false);

      // Checkpoint advance to playing on track 1 at 120s.
      const cp1 = await saveListeningCheckpoint(
        admin,
        {
          attemptId,
          userId: studentAId,
          ownerId: "tab-1",
          claimOwnership: false,
          expectedCheckpointRevision: 1,
          paperRevision: revision,
          phase: "playing",
          trackIndex: 0,
          mediaAssetId: mediaAssetIds[0]!,
          offsetMs: 120_000,
          currentItemId: q1Id,
          bookmarkedItemIds: [q14Id],
          volume: 0.75,
          answerRevision: 1,
          answers: [{ exerciseItemId: q1Id, optionId: "a" }],
        },
        new Date(t0.getTime() + 120_000),
      );
      expect(cp1).toMatchObject({ ok: true, status: "saved", checkpoint: { checkpointRevision: 2, phase: "playing" } });

      // Implausibly early completion is rejected (offset 0 and full offset immediately after starting).
      const earlyLockZero = await lockListeningAttempt(
        admin,
        {
          attemptId,
          userId: studentAId,
          ownerId: "tab-1",
          claimOwnership: false,
          expectedCheckpointRevision: 2,
          mediaAssetId: mediaAssetIds[3]!,
          offsetMs: 0,
          answerRevision: 1,
          responses: [{ exerciseItemId: q1Id, optionId: "a" }],
        },
        new Date(t0.getTime() + 121_000),
      );
      expect(earlyLockZero.ok).toBe(false);

      const earlyLockFast = await lockListeningAttempt(
        admin,
        {
          attemptId,
          userId: studentAId,
          ownerId: "tab-1",
          claimOwnership: false,
          expectedCheckpointRevision: 2,
          mediaAssetId: mediaAssetIds[3]!,
          offsetMs: 500_000,
          answerRevision: 1,
          responses: [{ exerciseItemId: q1Id, optionId: "a" }],
        },
        new Date(t0.getTime() + 122_000),
      );
      expect(earlyLockFast.ok).toBe(false);

      // Stale tab writer is rejected on checkpoint and answer save.
      const staleOwner = await saveListeningCheckpoint(
        admin,
        {
          attemptId,
          userId: studentAId,
          ownerId: "tab-2",
          claimOwnership: false,
          expectedCheckpointRevision: 2,
          paperRevision: revision,
          phase: "playing",
          trackIndex: 0,
          mediaAssetId: mediaAssetIds[0]!,
          offsetMs: 125_000,
          currentItemId: q1Id,
          bookmarkedItemIds: [],
          volume: 1,
        },
        new Date(t0.getTime() + 125_000),
      );
      expect(staleOwner).toMatchObject({ ok: false, reason: "stale_owner" });

      // Backward offset from same owner is rejected.
      const backward = await saveListeningCheckpoint(
        admin,
        {
          attemptId,
          userId: studentAId,
          ownerId: "tab-1",
          claimOwnership: false,
          expectedCheckpointRevision: 2,
          paperRevision: revision,
          phase: "playing",
          trackIndex: 0,
          mediaAssetId: mediaAssetIds[0]!,
          offsetMs: 10_000,
          currentItemId: q1Id,
          bookmarkedItemIds: [],
          volume: 0.75,
        },
        new Date(t0.getTime() + 130_000),
      );
      expect(backward).toMatchObject({ ok: false, reason: "stale_revision" });

      // Legacy saveTimedAttemptAnswers (missing owner/revision) is rejected on digital Listening.
      const legacySave = await saveTimedAttemptAnswers(
        admin,
        {
          attemptId,
          userId: studentAId,
          responses: [{ exerciseItemId: q18Id, text: "bypass" }],
        },
        new Date(t0.getTime() + 135_000),
      );
      expect(legacySave.ok).toBe(false);

      // Owner- and revision-checked save past minute 30 succeeds while playing!
      // Total audio duration = 4 * 500_000 = 2_000_000 ms (33m20s); past30 = 35m after playback_started_at.
      const past30 = new Date(t0.getTime() + 37 * 60_000);
      const lateSave = await saveListeningAnswers(
        admin,
        {
          attemptId,
          userId: studentAId,
          ownerId: "tab-1",
          answerRevision: 2,
          responses: [{ exerciseItemId: q18Id, text: "six" }],
        },
        past30,
      );
      expect(lateSave).toMatchObject({ ok: true, status: "saved" });

      // Explicit tab takeover switches owner without overwriting answers.
      const claimed = await claimListeningOwnership(
        admin,
        { attemptId, userId: studentAId, ownerId: "tab-2" },
        new Date(past30.getTime() + 1_000),
      );
      expect(claimed).toMatchObject({
        ok: true,
        status: "claimed",
        checkpoint: { activeOwnerId: "tab-2", checkpointRevision: 3, lastAnswerRevision: 2 },
        answers: expect.objectContaining({
          [q1Id]: { optionId: "a" },
          [q18Id]: { text: "six" },
        }),
      });

      // Stale tab-1 answer save and stale lock (even claiming with old revision) are rejected.
      const staleAnswerSave = await saveListeningAnswers(
        admin,
        {
          attemptId,
          userId: studentAId,
          ownerId: "tab-1",
          answerRevision: 3,
          responses: [{ exerciseItemId: q18Id, text: "OVERWRITTEN" }],
        },
        new Date(past30.getTime() + 2_000),
      );
      expect(staleAnswerSave).toMatchObject({ ok: false, reason: "stale_owner" });

      const staleRevisionSave = await saveListeningAnswers(
        admin,
        {
          attemptId,
          userId: studentAId,
          ownerId: "tab-2",
          answerRevision: 1,
          responses: [{ exerciseItemId: q18Id, text: "OLD_REV" }],
        },
        new Date(past30.getTime() + 3_000),
      );
      expect(staleRevisionSave).toMatchObject({ ok: false, reason: "stale_revision" });

      const staleLock = await lockListeningAttempt(
        admin,
        {
          attemptId,
          userId: studentAId,
          ownerId: "tab-1",
          claimOwnership: true,
          expectedCheckpointRevision: 2,
          mediaAssetId: mediaAssetIds[3]!,
          offsetMs: 495_000,
          answerRevision: 4,
          responses: [{ exerciseItemId: q18Id, text: "STALE_LOCK" }],
        },
        new Date(past30.getTime() + 4_000),
      );
      expect(staleLock).toMatchObject({ ok: false, reason: "stale_owner" });

      // Implausible final offset 0 even after elapsed duration is rejected.
      const zeroOffsetLock = await lockListeningAttempt(
        admin,
        {
          attemptId,
          userId: studentAId,
          ownerId: "tab-2",
          claimOwnership: false,
          expectedCheckpointRevision: 3,
          mediaAssetId: mediaAssetIds[3]!,
          offsetMs: 0,
          answerRevision: 5,
          responses: [{ exerciseItemId: q14Id, text: "rainforest" }],
        },
        new Date(past30.getTime() + 5_000),
      );
      expect(zeroOffsetLock.ok).toBe(false);

      // Atomic lock by active owner commits final keystroke in q14 and locks attempt.
      const locked = await lockListeningAttempt(
        admin,
        {
          attemptId,
          userId: studentAId,
          ownerId: "tab-2",
          claimOwnership: false,
          expectedCheckpointRevision: 3,
          mediaAssetId: mediaAssetIds[3]!,
          offsetMs: 495_000,
          answerRevision: 5,
          responses: [
            { exerciseItemId: q1Id, optionId: "a" },
            { exerciseItemId: q14Id, text: "rainforest" },
            { exerciseItemId: q18Id, text: "six" },
          ],
        },
        new Date(past30.getTime() + 10_000),
      );
      expect(locked).toMatchObject({ ok: true, status: "locked", checkpoint: { phase: "locked", activeOwnerId: "tab-2" } });

      // Claiming ownership on a locked attempt never reopens it.
      const claimLocked = await claimListeningOwnership(
        admin,
        { attemptId, userId: studentAId, ownerId: "tab-1" },
        new Date(past30.getTime() + 12_000),
      );
      expect(claimLocked).toMatchObject({ ok: true, status: "locked", checkpoint: { phase: "locked" } });

      // Idempotent retry returns already_locked without mutating answers.
      const lockRetry = await lockListeningAttempt(
        admin,
        {
          attemptId,
          userId: studentAId,
          ownerId: "tab-2",
          claimOwnership: false,
          expectedCheckpointRevision: 4,
          mediaAssetId: mediaAssetIds[3]!,
          offsetMs: 495_000,
          answerRevision: 9,
          responses: [{ exerciseItemId: q14Id, text: "WRONG" }],
        },
        new Date(past30.getTime() + 15_000),
      );
      expect(lockRetry).toMatchObject({
        ok: true,
        status: "already_locked",
        answers: expect.objectContaining({ [q14Id]: { text: "rainforest" } }),
      });

      // Post-lock answer save is rejected.
      const postLockSave = await saveTimedAttemptAnswers(
        admin,
        { attemptId, userId: studentAId, responses: [{ exerciseItemId: q14Id, text: "tampered" }] },
        new Date(past30.getTime() + 20_000),
      );
      expect(postLockSave).toMatchObject({ ok: true, status: "locked" });

      // Reload keeps locked confirmation phase.
      const reloaded = await loadActiveTimedAttempt(
        admin,
        { userId: studentAId, exerciseId, expectedRevision: revision },
        new Date(past30.getTime() + 25_000),
      );
      expect(reloaded).toMatchObject({
        status: "active",
        attempt: { digitalListening: true, listeningCheckpoint: { phase: "locked" } },
      });

      // Non-empty replacement payloads are rejected on digital Listening finalization.
      const tamperedFinalize = await finalizeTimedAttempt(
        admin,
        {
          attemptId,
          userId: studentAId,
          reason: "manual",
          responses: [{ exerciseItemId: q14Id, text: "tampered" }],
        },
        new Date(past30.getTime() + 28_000),
      );
      expect(tamperedFinalize.ok).toBe(false);

      // Explicit submission without replacement payloads grades from the locked snapshot (7/6/6/6 + /25).
      const finalized = await finalizeTimedAttempt(
        admin,
        {
          attemptId,
          userId: studentAId,
          reason: "manual",
        },
        new Date(past30.getTime() + 30_000),
      );
      expect(finalized).toMatchObject({
        ok: true,
        digitalListening: true,
        score: 3,
        maxScore: 25,
        answeredCount: 3,
        unansweredCount: 22,
        partScores: [
          expect.objectContaining({ position: 1, correct: 1, total: 7 }),
          expect.objectContaining({ position: 2, correct: 0, total: 6 }),
          expect.objectContaining({ position: 3, correct: 2, total: 6 }),
          expect.objectContaining({ position: 4, correct: 0, total: 6 }),
        ],
      });
    } finally {
      if (prevAllowlist === undefined) delete process.env.DIGITAL_LISTENING_SLUGS;
      else process.env.DIGITAL_LISTENING_SLUGS = prevAllowlist;
    }
  });
});

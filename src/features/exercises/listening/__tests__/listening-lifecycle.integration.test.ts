import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { importDictation } from "@/features/content/import-dictation";
import { importExerciseDraft } from "@/features/content/import-exercise";
import type { StructuredExerciseImport } from "@/features/exercises/contracts/types";
import { submitDictation } from "@/features/exercises/dictation/actions";
import { loadDictationExercise } from "@/features/exercises/dictation/loader";
import {
  checkPracticeSentence,
  finishPractice,
  loadPracticeTranscript,
  revealPracticeSentence,
  savePracticeDraft,
  savePracticePosition,
  startPractice,
} from "@/features/exercises/dictation/practice/actions";
import { loadPracticeResult } from "@/features/exercises/dictation/practice/loader";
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
import { loadStructuredExercise } from "@/features/exercises/structured/loader";
import { getPublicEnv, getServerEnv } from "@/lib/env";
import { createPlaybackUrl } from "@/lib/media/actions";
import type { Database } from "@/lib/supabase/database.types";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  redirect: (target: string) => { throw new Error(`NEXT_REDIRECT:${target}`); },
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
}));
const { getUser, getSupabaseServerClient, presignDownloadUrl } = vi.hoisted(() => ({
  getUser: vi.fn(),
  getSupabaseServerClient: vi.fn(),
  presignDownloadUrl: vi.fn(),
}));
vi.mock("@/lib/auth/get-user", () => ({ getUser }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient }));
vi.mock("@/lib/media/storage", () => ({ presignDownloadUrl }));

function required<T>(result: { data: T; error: unknown }): NonNullable<T> {
  if (result.error) throw result.error;
  if (result.data == null) throw new Error("Expected a database response");
  return result.data;
}

const { NEXT_PUBLIC_SUPABASE_URL: url, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: anonKey } = getPublicEnv();
const { SUPABASE_SERVICE_ROLE_KEY: serviceKey, RUN_INTEGRATION } = getServerEnv();
const runIntegration = RUN_INTEGRATION === "1";

describe.skipIf(!runIntegration)("digital Listening checkpoints, lock, RLS, and submission", () => {
  const admin = createClient<Database>(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const stamp = randomUUID();
  const courseSlug = `int-listening-${stamp}`;
  const exerciseSlug = `int-l01-${stamp}`;
  const password = "int-listening-password-1";

  let teacherId = "";
  let studentAId = "";
  let studentBId = "";
  let unenrolledId = "";
  let courseId = "";
  let skillId = "";
  let createdSkill = false;
  let exerciseId = "";
  let revision = 1;
  const mediaAssetIds: string[] = [];
  const createdAllAssetIds: string[] = [];
  const itemIdsByKey = new Map<string, string>();
  let sharedKey = "";
  let groupId = "";
  let assignmentId = "";
  const clients = new Map<string, ReturnType<typeof createClient<Database>>>();
  const anon = createClient<Database>(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  async function createAccount(suffix: string) {
    const email = `e2e-int-${suffix}-${stamp}@example.com`;
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (created.error) throw created.error;
    const id = created.data.user.id;
    const client = createClient<Database>(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    clients.set(id, client);
    const signed = await client.auth.signInWithPassword({ email, password });
    if (signed.error) throw signed.error;
    expect(signed.data.user?.id).toBe(id);
    return id;
  }

  function asLearner(id: string) {
    const client = clients.get(id)!;
    getUser.mockResolvedValue({ id });
    getSupabaseServerClient.mockResolvedValue(client);
    return client;
  }

  async function createLesson(suffix: string) {
    const lines = [
      { position: 1, study_text: "Our train leaves tomorrow." },
      { position: 2, study_text: "Please bring your umbrella." },
    ];
    const lessonId = await importDictation(admin, {
      courseSlug, skillCode: "LISTENING", exerciseType: "dictation",
      slug: `int-dictation-${suffix}-${stamp}`, title: "Shared recording",
      instructions: "Type what you hear.",
      source: { provider: "original", sourceUrl: null, permissionStatus: "owned" },
      audio: { objectKey: sharedKey },
      items: lines.map(({ position, study_text }) => ({
        position, transcript: study_text, startMs: position * 5000, endMs: position * 5000 + 3000,
        scoring: { mode: "word_accuracy", ignoreCase: true, ignorePunctuation: true },
      })),
    }, { id: teacherId, role: "teacher" });
    const publish = async () => required(await admin.from("exercises").update({ is_published: true })
      .eq("id", lessonId).select("content_revision").single()).content_revision;
    const study = async (contentRevision: number, enabled = true) => {
      const { error } = await admin.rpc("publish_dictation_study", {
        p_exercise_id: lessonId, p_content_revision: contentRevision, p_lines: enabled ? lines : [], p_enabled: enabled,
      });
      if (error) throw error;
    };
    return { lessonId, lines, publish, study };
  }

  beforeAll(async () => {
    teacherId = await createAccount("lt");
    expect((await admin.from("profiles").update({ role: "teacher" }).eq("id", teacherId)).error).toBeNull();
    studentAId = await createAccount("la");
    studentBId = await createAccount("lb");
    unenrolledId = await createAccount("outside");
    presignDownloadUrl.mockResolvedValue({
      url: "https://example.test/signed", expiresAt: "2026-12-26T11:00:00Z",
    });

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

    sharedKey = audioKeys[0];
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
  }, 60_000);

  afterAll(async () => {
    for (const uid of [studentAId, studentBId].filter(Boolean)) {
      await admin.from("attempts").delete().eq("user_id", uid);
    }
    if (assignmentId) await admin.from("classroom_assignments").delete().eq("id", assignmentId);
    if (groupId) await admin.from("classroom_groups").delete().eq("id", groupId);
    if (courseId) await admin.from("exercises").delete().eq("course_id", courseId);
    if (createdAllAssetIds.length) await admin.from("media_assets").delete().in("id", createdAllAssetIds);
    if (courseId) await admin.from("courses").delete().eq("id", courseId);
    if (createdSkill && skillId) await admin.from("skills").delete().eq("id", skillId);
    for (const uid of clients.keys()) {
      await admin.auth.admin.deleteUser(uid);
    }
  });

  it("P3 keeps study text private and preserves paper playback and owner history across pause and revision", async () => {
    const { lessonId, lines, publish, study } = await createLesson("access");
    const contentRevision = await publish();
    const start = () => startPractice({ exerciseId: lessonId, startWithoutPreview: true });
    const assetId = mediaAssetIds[0];
    const learner = asLearner(studentBId);
    expect(await start()).toMatchObject({ ok: false });
    expect((await learner.from("media_assets").select("object_key").eq("id", assetId)).error).toBeTruthy();
    expect((await learner.from("dictation_study_lines").select("study_text").eq("exercise_id", lessonId)).error).toBeTruthy();
    await study(contentRevision);
    const outsider = asLearner(unenrolledId);
    presignDownloadUrl.mockClear();
    expect(required(await outsider.from("media_assets").select("id").eq("id", assetId))).toEqual([]);
    expect(await createPlaybackUrl(assetId)).toMatchObject({ ok: false });
    expect(await start()).toMatchObject({ ok: false });
    expect(presignDownloadUrl).not.toHaveBeenCalled();
    asLearner(studentBId);
    const started = await start();
    if (!started.ok) throw new Error(started.error);
    const { sessionId } = started.workspace;
    expect(started.workspace).toMatchObject({
      activeTab: "dictation", transcriptOpenedAt: null,
      items: [
        { mediaAssetId: assetId, startMs: 5000, endMs: 8000, audioUrl: "" },
        { mediaAssetId: assetId, startMs: 10000, endMs: 13000, audioUrl: "" },
      ],
    });
    expect(JSON.stringify(started)).not.toContain(sharedKey);
    expect(JSON.stringify(started)).not.toContain(lines[0].study_text);
    expect(await revealPracticeSentence({ sessionId, itemId: started.workspace.activeItemId })).toMatchObject({ ok: false });
    expect(await createPlaybackUrl(assetId)).toMatchObject({ ok: true, durationMs: 500_000 });
    expect(presignDownloadUrl).toHaveBeenCalledWith(sharedKey);

    asLearner(studentAId);
    expect(await loadPracticeTranscript({ sessionId })).toMatchObject({ ok: false });
    expect(await finishPractice({ sessionId, confirmUnresolved: true })).toMatchObject({ ok: false });
    asLearner(studentBId);
    const finished = await finishPractice({ sessionId, confirmUnresolved: true });
    if (!finished.ok) throw new Error(finished.error);
    const open = await start();
    if (!open.ok) throw new Error(open.error);
    const transcript = () => loadPracticeTranscript({ sessionId: open.workspace.sessionId });

    const enrollment = { user_id: studentBId, course_id: courseId, status: "active" };
    const revoke = () => admin.from("enrollments").delete().eq("user_id", studentBId).eq("course_id", courseId);
    expect((await revoke()).error).toBeNull();
    try {
      presignDownloadUrl.mockClear();
      expect(await createPlaybackUrl(assetId)).toMatchObject({ ok: false });
      expect(await transcript()).toMatchObject({ ok: false });
      expect(await start()).toMatchObject({ ok: false });
      expect(await loadPracticeResult(sessionId)).toEqual(finished.result);
      asLearner(studentAId);
      expect(await loadPracticeResult(sessionId)).toBeNull();
      getUser.mockResolvedValue(null);
      getSupabaseServerClient.mockResolvedValue(anon);
      expect((await anon.from("media_assets").select("id").eq("id", assetId)).error).toBeTruthy();
      expect((await anon.from("dictation_practice_results").select("id").eq("id", sessionId)).error).toBeTruthy();
      await expect(createPlaybackUrl(assetId)).rejects.toThrow("NEXT_REDIRECT:/login");
      expect(await start()).toMatchObject({ ok: false });
      expect(await loadPracticeResult(sessionId)).toBeNull();
      expect(presignDownloadUrl).not.toHaveBeenCalled();
    } finally {
      expect((await admin.from("enrollments").insert(enrollment)).error).toBeNull();
    }
    asLearner(studentBId);
    expect(await transcript()).toMatchObject({ ok: true, lines: [{ text: lines[0].study_text }, { text: lines[1].study_text }] });
    await study(contentRevision, false);
    expect(await start()).toMatchObject({ ok: false });
    expect(await transcript()).toMatchObject({ ok: false });
    const paper = await loadStructuredExercise(exerciseId);
    expect(paper.parts[0].audio).toMatchObject({ mediaAssetId: assetId, url: "https://example.test/signed" });
    expect(JSON.stringify(paper)).not.toContain(sharedKey);
    expect((await admin.from("exercises").update({ is_published: false }).eq("id", lessonId)).error).toBeNull();
    expect((await admin.from("exercise_items").update({ prompt: "Edited" }).eq("exercise_id", lessonId)).error).toBeNull();
    const nextRevision = await publish();
    expect(nextRevision).toBeGreaterThan(contentRevision);
    expect(await start()).toMatchObject({ ok: false });
    await study(nextRevision);
    expect(await transcript()).toMatchObject({ ok: false });
    expect(await start()).toMatchObject({ ok: true, workspace: { transcriptOpenedAt: null } });
    expect(await loadPracticeResult(sessionId)).toEqual(finished.result);
    expect(await loadStructuredExercise(exerciseId)).toEqual(paper);
  }, 60_000);

  it("P4 preserves the timed paper deadline through independent practice", async () => {
    asLearner(studentBId);
    const { lessonId, publish, study } = await createLesson("timed");
    await study(await publish());
    const args = { userId: studentBId, exerciseId, expectedRevision: revision };
    const now = new Date("2026-12-26T10:00:00.000Z");
    const timed = await startTimedAttempt(admin, {
      ...args, durationMinutes: 30, resolveDigitalListening: async () => ({ enabled: false }),
    }, now);
    if (!timed.ok || timed.state.status !== "active") throw new Error("Expected a timed Listening attempt");
    const { attempt } = timed.state;
    expect(attempt.expiresAt).toBeTruthy();
    try {
      const practice = await startPractice({ exerciseId: lessonId, startWithoutPreview: true });
      if (!practice.ok) throw new Error(practice.error);
      expect(await finishPractice({ sessionId: practice.workspace.sessionId, confirmUnresolved: true }))
        .toMatchObject({ ok: true });
      const later = new Date(now.getTime() + 60_000);
      expect(await loadActiveTimedAttempt(admin, args, later)).toEqual({
        status: "active", attempt: { ...attempt, serverNow: later.toISOString() },
      });
    } finally {
      expect((await admin.from("attempts").delete().eq("id", attempt.attemptId)).error).toBeNull();
    }
  });

  it("P4 releases assignment reviews only on completion and reports word accuracy to the teacher", async () => {
    const { lessonId, lines, publish, study } = await createLesson("assignment");
    await study(await publish());
    groupId = required(await admin.from("classroom_groups").insert({
      teacher_id: teacherId, course_id: courseId, name: "Shared recording class",
    }).select("id").single()).id;
    expect((await admin.from("classroom_members").insert({ group_id: groupId, student_id: studentAId })).error).toBeNull();
    assignmentId = required(await admin.from("classroom_assignments").insert({
      group_id: groupId, exercise_id: lessonId,
    }).select("id").single()).id;
    const learner = asLearner(studentAId);
    const payload = await loadDictationExercise(lessonId);
    expect(JSON.stringify(payload)).not.toContain(lines[0].study_text);
    expect(JSON.stringify(payload)).not.toContain(sharedKey);
    const answers = [
      { exerciseItemId: payload.items[0].id, response: "Our train leaves" },
      { exerciseItemId: payload.items[1].id, response: "Please bring your" },
    ];
    const input = { exerciseId: lessonId, assignmentId, submissionId: randomUUID() };
    const reviews = () => learner.from("attempt_item_reviews").select("feedback").eq("attempt_id", input.submissionId);
    const incomplete = await submitDictation({ ...input, answers: answers.slice(0, 1) });
    expect(incomplete).toMatchObject({ ok: false });
    expect(JSON.stringify(incomplete)).not.toContain(lines[0].study_text);
    expect(required(await reviews())).toEqual([]);
    expect(await submitDictation({ ...input, answers })).toMatchObject({ ok: true, score: 0.75, maxScore: 1 });
    expect(required(await reviews())).toHaveLength(2);
    const teacher = clients.get(teacherId)!;
    const results = required(await teacher.rpc("classroom_course_results", { p_course_id: courseId, p_group_id: groupId }));
    expect(results).toContainEqual(expect.objectContaining({
      assignment_id: assignmentId, score: 0.75, max_score: 1, review_unlocked: true,
    }));
  });

  it("enforces checkpoint RLS, tab ownership, plausible progress, post-30-minute saves, atomic lock, central eligibility, and 7/6/6/6 grading", async () => {
    const q1Id = itemIdsByKey.get("l01-q01")!;
    const q14Id = itemIdsByKey.get("l01-q14")!;
    const q18Id = itemIdsByKey.get("l01-q18")!;
    const t0 = new Date("2026-12-26T10:00:00.000Z");
    vi.stubEnv("DIGITAL_LISTENING_SLUGS", exerciseSlug);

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
      const anonRead = await anon.from("listening_attempt_checkpoints").select("*");
      expect(anonRead.error).not.toBeNull();

      const studentAClient = asLearner(studentAId);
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

      const studentBClient = clients.get(studentBId)!;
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

      // P2/P4: round-trip a draft and lost responses while the shared paper has a live checkpoint.
      const readPaper = (elapsed: number) => loadActiveTimedAttempt(
        admin, startConfig, new Date(t0.getTime() + elapsed),
      );
      const paperBefore = await readPaper(120_000);
      expect(paperBefore).toMatchObject({
        status: "active", attempt: {
          attemptId, answers: { [q1Id]: { optionId: "a" } },
          listeningCheckpoint: { offsetMs: 120_000, checkpointRevision: 2 },
        },
      });
      const { lessonId, publish, study } = await createLesson("checkpoint");
      await study(await publish());
      const begin = () => startPractice({ exerciseId: lessonId, startWithoutPreview: true });
      const started = await begin();
      if (!started.ok) throw new Error(started.error);
      const { sessionId, revision: initialRevision, items } = started.workspace;
      const item = { sessionId, itemId: items[1].itemId };
      const moved = await savePracticePosition({ ...item, expectedRevision: initialRevision });
      if (!moved.ok) throw new Error(moved.error);
      const draft = "Please bring";
      expect(await savePracticeDraft({ ...item, expectedRevision: moved.revision, draft })).toMatchObject({ ok: true });
      presignDownloadUrl.mockRejectedValueOnce(new Error("Simulated signing interruption"));
      expect(await createPlaybackUrl(items[1].mediaAssetId)).toMatchObject({ ok: false });
      expect(await createPlaybackUrl(items[1].mediaAssetId)).toMatchObject({ ok: true });
      expect(await begin()).toMatchObject({
        ok: true, workspace: { sessionId, activeItemId: item.itemId, items: [{}, { draft }] },
      });
      const check = { ...item, response: draft, requestId: randomUUID() };
      const checked = await checkPracticeSentence(check);
      expect(checked).toMatchObject({ ok: true, item: { checkCount: 1 }, feedback: { exact: false } });
      expect(await checkPracticeSentence(check)).toEqual(checked);
      const finish = { sessionId, confirmUnresolved: true };
      const completed = await finishPractice(finish);
      expect(completed).toMatchObject({ ok: true, result: { attemptId: sessionId } });
      expect(await finishPractice(finish)).toEqual(completed);
      expect(required(await studentAClient.from("attempts").select("id").eq("exercise_id", lessonId))).toEqual([{ id: sessionId }]);
      expect(required(await studentAClient.from("attempts").select("id").eq("exercise_id", exerciseId))).toEqual([{ id: attemptId }]);
      if (paperBefore.status !== "active") throw new Error("Expected an active Listening paper");
      expect(await readPaper(121_000)).toEqual({
        status: "active", attempt: { ...paperBefore.attempt, serverNow: new Date(t0.getTime() + 121_000).toISOString() },
      });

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

      // Even a refreshed checkpoint and inflated answer revision cannot replace a newer owner's edit.
      const staleRetry = await lockListeningAttempt(admin, {
        attemptId, userId: studentAId, ownerId: "tab-1", claimOwnership: true,
        expectedCheckpointRevision: 3, mediaAssetId: mediaAssetIds[3]!, offsetMs: 495_000,
        answerRevision: 9, responses: [{ exerciseItemId: q18Id, text: "OLDER" }],
      }, new Date(past30.getTime() + 4_500));
      expect(staleRetry).toMatchObject({
        ok: false, reason: "stale_owner", answers: { [q18Id]: { text: "six" } },
      });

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
      vi.unstubAllEnvs();
    }
  }, 90_000);
});

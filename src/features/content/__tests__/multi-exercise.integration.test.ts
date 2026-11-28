import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { importExerciseDraft, validateExerciseImport } from "@/features/content/import-exercise";
import { publishExercise } from "@/features/content/publish-exercise";
import { gradeStructuredSubmission } from "@/features/exercises/grading/grade-item";
import type { StructuredExerciseImport } from "@/features/exercises/contracts/types";
import { getPublicEnv } from "@/lib/env";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Database, Json } from "@/lib/supabase/database.types";

const RUN = process.env.RUN_INTEGRATION === "1";
const stamp = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
const password = "multi-exercise-integration-pw";

let db: SupabaseClient<Database>;
let teacher: SupabaseClient<Database>;
let otherTeacher: SupabaseClient<Database>;
let studentA: SupabaseClient<Database>;
let studentB: SupabaseClient<Database>;
let anon: SupabaseClient<Database>;

let teacherId = "";
let otherTeacherId = "";
let studentAId = "";
let courseId = "";
let skillReadingId = "";
let skillVocabId = "";
let classroomGroupId = "";
let mediaAssetId = "";
const userIds: string[] = [];
const createdExerciseIds: string[] = [];

const courseSlug = `multi-course-${stamp}`;

function loadFixture(name: string): StructuredExerciseImport {
  const path = join(
    process.cwd(),
    "src",
    "features",
    "exercises",
    "contracts",
    "fixtures",
    name,
  );
  return JSON.parse(readFileSync(path, "utf8")) as StructuredExerciseImport;
}

async function provisionUser(role: "teacher" | "student", label: string) {
  const email = `multi-${label}-${stamp}@example.com`;
  const created = await db.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error || !created.data.user) throw created.error ?? new Error("User creation failed.");
  userIds.push(created.data.user.id);
  if (role === "teacher") {
    const promoted = await db.from("profiles").update({ role: "teacher" }).eq("id", created.data.user.id);
    if (promoted.error) throw promoted.error;
  }
  const env = getPublicEnv();
  const client = createClient<Database>(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const signedIn = await client.auth.signInWithPassword({ email, password });
  if (signedIn.error) throw signedIn.error;
  return { id: created.data.user.id, client };
}

beforeAll(async () => {
  if (!RUN) return;
  db = getSupabaseAdminClient();
  const env = getPublicEnv();
  anon = createClient<Database>(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const [t1, t2, s1, s2] = await Promise.all([
    provisionUser("teacher", "owner"),
    provisionUser("teacher", "other"),
    provisionUser("student", "a"),
    provisionUser("student", "b"),
  ]);
  teacher = t1.client;
  teacherId = t1.id;
  otherTeacher = t2.client;
  otherTeacherId = t2.id;
  studentA = s1.client;
  studentAId = s1.id;
  studentB = s2.client;

  const course = await db
    .from("courses")
    .insert({ slug: courseSlug, name: `Integration Course ${stamp}`, is_published: true })
    .select("id")
    .single();
  if (course.error) throw course.error;
  courseId = course.data.id;

  // Reuse seeded READING/VOCABULARY skills if present, otherwise create isolated test skills.
  const ensureSkill = async (code: string, name: string) => {
    const existing = await db.from("skills").select("id").eq("code", code).maybeSingle();
    if (existing.error) throw existing.error;
    if (existing.data) return existing.data.id;
    const inserted = await db.from("skills").insert({ code, name }).select("id").single();
    if (inserted.error) throw inserted.error;
    return inserted.data.id;
  };
  skillReadingId = await ensureSkill("READING", "Reading");
  skillVocabId = await ensureSkill("VOCABULARY", "Vocabulary");

  const linkRes = await db.from("course_skills").insert([
    { course_id: courseId, skill_id: skillReadingId },
    { course_id: courseId, skill_id: skillVocabId },
  ]);
  if (linkRes.error) throw linkRes.error;

  const tcRes = await db.from("teacher_courses").insert({ teacher_id: teacherId, course_id: courseId });
  if (tcRes.error) throw tcRes.error;

  const enrollRes = await db.from("enrollments").insert({
    user_id: studentAId,
    course_id: courseId,
    status: "active",
  });
  if (enrollRes.error) throw enrollRes.error;

  const group = await db
    .from("classroom_groups")
    .insert({ name: `Group ${stamp}`, teacher_id: teacherId, course_id: courseId })
    .select("id")
    .single();
  if (group.error) throw group.error;
  classroomGroupId = group.data.id;

  const asset = await db
    .from("media_assets")
    .insert({
      provider: "r2",
      object_key: `courses/${courseSlug}/READING/reading-rls-${stamp}/images/${crypto.randomUUID()}.png`,
      mime_type: "image/png",
      asset_kind: "image",
      upload_state: "ready",
      size_bytes: 1234,
      created_by: teacherId,
    })
    .select("id")
    .single();
  if (asset.error) throw asset.error;
  mediaAssetId = asset.data.id;
}, 30_000);

afterAll(async () => {
  if (!RUN) return;
  for (const id of createdExerciseIds) {
    await db.from("exercises").delete().eq("id", id);
  }
  if (mediaAssetId) await db.from("media_assets").delete().eq("id", mediaAssetId);
  if (classroomGroupId) await db.from("classroom_groups").delete().eq("id", classroomGroupId);
  if (courseId) await db.from("courses").delete().eq("id", courseId);
  for (const id of userIds) await db.auth.admin.deleteUser(id);
}, 30_000);

describe.skipIf(!RUN)("multi-exercise platform foundation integration", () => {
  it("runs dry-run, draft import, publication, grading, idempotent repeat import, and rollback", async () => {
    const reading = loadFixture("reading-test.example.json");
    reading.courseSlug = courseSlug;
    reading.slug = `reading-flow-${stamp}`;

    // 1. Validate dry-run leaves zero rows.
    const validated = await validateExerciseImport(db, reading, { id: teacherId, role: "teacher" });
    expect(validated.kind).toBe("structured");
    const beforeCount = await db
      .from("exercises")
      .select("id", { count: "exact", head: true })
      .eq("slug", reading.slug);
    expect(beforeCount.count).toBe(0);

    // 2. Import draft: invisible to student and anon, visible to staff.
    const firstImport = await importExerciseDraft(db, reading, { id: teacherId, role: "teacher" });
    createdExerciseIds.push(firstImport.exerciseId);
    expect(firstImport.created).toBe(true);
    expect(firstImport.partCount).toBe(3);
    expect(firstImport.itemCount).toBe(3);

    expect((await studentA.from("exercises").select("id").eq("id", firstImport.exerciseId)).data).toHaveLength(0);
    const anonDraftRes = await anon.from("exercises").select("id").eq("id", firstImport.exerciseId);
    expect(anonDraftRes.error).not.toBeNull();
    expect(anonDraftRes.data).toBeNull();
    expect((await studentA.from("exercise_parts").select("id").eq("exercise_id", firstImport.exerciseId)).data).toHaveLength(0);

    // 3. Another teacher unassigned to the course cannot re-import, mutate, or publish teacher A's draft.
    expect(
      (await otherTeacher.from("exercise_parts").update({ title: "Stolen" }).eq("exercise_id", firstImport.exerciseId).select("id")).data,
    ).toHaveLength(0);
    await expect(
      importExerciseDraft(db, reading, { id: otherTeacherId, role: "teacher" }),
    ).rejects.toThrow(/not assigned/i);
    await expect(
      publishExercise(db, firstImport.exerciseId, { id: otherTeacherId, role: "teacher" }),
    ).rejects.toThrow(/not be found|not assigned|not available/i);

    // 4. Publish and verify visibility + private answer_keys boundary.
    await publishExercise(db, firstImport.exerciseId, { id: teacherId, role: "teacher" });
    expect((await studentA.from("exercises").select("id").eq("id", firstImport.exerciseId)).data).toHaveLength(1);
    expect((await studentA.from("exercise_parts").select("id").eq("exercise_id", firstImport.exerciseId)).data).toHaveLength(3);
    expect((await studentA.from("answer_keys").select("id")).data).toHaveLength(0);
    const anonKeyRes = await anon.from("answer_keys").select("id");
    expect(anonKeyRes.error).not.toBeNull();
    expect(anonKeyRes.data).toBeNull();

    // 5. Classroom assignment RLS allows published reading_test in the same course for assigned teacher, refuses unassigned teacher.
    const unassignedAssign = await otherTeacher
      .from("classroom_assignments")
      .insert({ group_id: classroomGroupId, exercise_id: firstImport.exerciseId });
    expect(unassignedAssign.error).not.toBeNull();
    const assignResult = await teacher
      .from("classroom_assignments")
      .insert({ group_id: classroomGroupId, exercise_id: firstImport.exerciseId })
      .select("id")
      .single();
    expect(assignResult.error).toBeNull();
    await db.from("classroom_assignments").delete().eq("id", assignResult.data!.id);

    // 6. Grade and save atomic submission + verify receipt idempotency + cross-student isolation.
    const itemsRes = await db
      .from("exercise_items")
      .select("id, position, item_kind")
      .eq("exercise_id", firstImport.exerciseId)
      .order("position");
    if (itemsRes.error || !itemsRes.data) throw itemsRes.error;
    const keysRes = await db
      .from("answer_keys")
      .select("exercise_item_id, answer, scoring_config")
      .in("exercise_item_id", itemsRes.data.map((item) => item.id));
    if (keysRes.error || !keysRes.data) throw keysRes.error;

    const submissionId = crypto.randomUUID();
    const responses = [
      { exerciseItemId: itemsRes.data[0].id, optionId: "opt-b" },
      { exerciseItemId: itemsRes.data[1].id, optionId: "club-b" },
      { exerciseItemId: itemsRes.data[2].id, text: "UP" },
    ];
    const graded = gradeStructuredSubmission({
      items: itemsRes.data.map((item) => {
        const key = keysRes.data.find((row) => row.exercise_item_id === item.id)!;
        return {
          id: item.id,
          itemKind: item.item_kind as "question",
          answerKey: { answer: key.answer, scoringConfig: key.scoring_config } as never,
        };
      }),
      responses,
    });
    expect(graded.score).toBe(3);
    expect(graded.maxScore).toBe(3);

    const payload = { ok: true, attemptId: submissionId, score: graded.score, maxScore: graded.maxScore, items: graded.items };
    const expectedSnapshot = itemsRes.data.map((item) => {
      const key = keysRes.data.find((row) => row.exercise_item_id === item.id);
      return { id: item.id, kind: item.item_kind, answer: key?.answer ?? null, config: key?.scoring_config ?? null };
    });
    const pAnswers = graded.items.map((item, idx) => ({
      exercise_item_id: item.exerciseItemId,
      response: responses[idx],
      score: item.score,
      is_correct: item.isCorrect,
      feedback: item.feedback,
    }));

    const saveRpc = await db.rpc("save_exercise_submission", {
      p_submission_id: submissionId,
      p_user_id: studentAId,
      p_exercise_id: firstImport.exerciseId,
      p_assignment_id: null as unknown as string,
      p_request: responses as Json,
      p_result: payload as Json,
      p_answers: pAnswers as Json,
      p_expected: expectedSnapshot as Json,
      p_score: graded.score,
      p_max_score: graded.maxScore,
      p_metadata: {} as Json,
      p_finalization_reason: "manual",
    });
    expect(saveRpc.error).toBeNull();

    // Student A sees own attempt; Student B gets 0 rows and anon is denied at privilege level.
    expect((await studentA.from("attempts").select("id").eq("id", submissionId)).data).toHaveLength(1);
    expect((await studentB.from("attempts").select("id").eq("id", submissionId)).data).toHaveLength(0);
    const anonAttemptRes = await anon.from("attempts").select("id").eq("id", submissionId);
    expect(anonAttemptRes.error).not.toBeNull();
    expect(anonAttemptRes.data).toBeNull();

    // Students and anon cannot call privileged RPCs directly.
    expect(
      (await studentA.rpc("import_exercise_draft", {
        p_actor_id: studentAId,
        p_actor_role: "teacher",
        p_course_id: courseId,
        p_skill_id: skillReadingId,
        p_exercise: {},
        p_parts: [],
        p_items: [],
        p_media_links: [],
      })).error?.code,
    ).toBe("42501");

    // 7. Repeat import after unpublishing preserves UUIDs and refuses dropping referenced items.
    await db.from("exercises").update({ is_published: false }).eq("id", firstImport.exerciseId);

    const repeatImport = await importExerciseDraft(
      db,
      { ...reading, title: "Example Reading Test Updated" },
      { id: teacherId, role: "teacher" },
    );
    expect(repeatImport.created).toBe(false);
    expect(repeatImport.exerciseId).toBe(firstImport.exerciseId);

    const itemsAfter = await db
      .from("exercise_items")
      .select("id")
      .eq("exercise_id", firstImport.exerciseId)
      .order("position");
    expect(itemsAfter.data?.map((row) => row.id)).toEqual(itemsRes.data.map((row) => row.id));

    // Dropping a referenced item fails atomically and leaves title unchanged.
    const truncated = structuredClone(reading);
    truncated.items = truncated.items.slice(0, 2);
    await expect(
      importExerciseDraft(db, { ...truncated, title: "Should Rollback" }, { id: teacherId, role: "teacher" }),
    ).rejects.toThrow(/saved attempts/);
    const titleCheck = await db.from("exercises").select("title").eq("id", firstImport.exerciseId).single();
    expect(titleCheck.data?.title).toBe("Example Reading Test Updated");

    // 8. Interrupted/failing RPC transaction rolls back cleanly with zero partial rows.
    const failedImportSlug = `rollback-slug-${stamp}`;
    const rollbackRpc = await db.rpc("import_exercise_draft", {
      p_actor_id: teacherId,
      p_actor_role: "teacher",
      p_course_id: courseId,
      p_skill_id: skillReadingId,
      p_exercise: { slug: failedImportSlug, title: "Should not persist", exercise_type: "reading_test" },
      p_parts: [{ part_key: "p1", position: 1, title: "Part 1", stimulus: { kind: "none" } }],
      p_items: [{ stable_key: "i1", part_key: "missing-part", position: 1, item_kind: "question", content: {} }],
      p_media_links: [],
    });
    expect(rollbackRpc.error).not.toBeNull();
    expect(
      (await db.from("exercises").select("id").eq("slug", failedImportSlug)).data,
    ).toHaveLength(0);
  });

  it("enforces study_completions RLS and media_assets link visibility", async () => {
    const vocab = loadFixture("vocab-deck.example.json");
    vocab.courseSlug = courseSlug;
    vocab.slug = `vocab-flow-${stamp}`;

    const imported = await importExerciseDraft(db, vocab, { id: teacherId, role: "teacher" });
    createdExerciseIds.push(imported.exerciseId);

    // Link an image asset via exercise_media_links while draft -> hidden to student until published.
    const partRow = await db.from("exercise_parts").select("id").eq("exercise_id", imported.exerciseId).single();
    if (partRow.error) throw partRow.error;
    const linkInsert = await db.from("exercise_media_links").insert({
      exercise_id: imported.exerciseId,
      part_id: partRow.data.id,
      media_asset_id: mediaAssetId,
      role: "stimulus_image",
      slot_key: "main",
      alt_text: "Sample card image",
    });
    if (linkInsert.error) throw linkInsert.error;

    // Draft: student cannot insert study_completions or see linked media_asset.
    const draftStudy = await studentA.from("study_completions").insert({
      user_id: studentAId,
      exercise_id: imported.exerciseId,
      mode: "flashcards",
    });
    expect(draftStudy.error).not.toBeNull();
    expect((await studentA.from("media_assets").select("id").eq("id", mediaAssetId)).data).toHaveLength(0);

    // Publish without R2 call by updating directly in this DB-only test to verify RLS policy.
    await db.from("exercises").update({ is_published: true }).eq("id", imported.exerciseId);

    // Published: student A sees media_asset (safe columns only) and can record study_completions.
    expect((await studentA.from("media_assets").select("id, mime_type").eq("id", mediaAssetId)).data).toHaveLength(1);
    const anonMediaRes = await anon.from("media_assets").select("id").eq("id", mediaAssetId);
    expect(anonMediaRes.error).not.toBeNull();
    expect(anonMediaRes.data).toBeNull();

    const studySave = await studentA.from("study_completions").insert({
      user_id: studentAId,
      exercise_id: imported.exerciseId,
      mode: "flashcards",
      progress: { reviewed: 2 },
    });
    expect(studySave.error).toBeNull();
    expect((await studentA.from("study_completions").select("id").eq("exercise_id", imported.exerciseId)).data).toHaveLength(1);
    expect((await studentB.from("study_completions").select("id").eq("exercise_id", imported.exerciseId)).data).toHaveLength(0);
    const anonStudyRes = await anon.from("study_completions").select("id").eq("exercise_id", imported.exerciseId);
    expect(anonStudyRes.error).not.toBeNull();
    expect(anonStudyRes.data).toBeNull();
  });
});

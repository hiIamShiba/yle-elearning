import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import { importExerciseDraft } from "@/features/content/import-exercise";
import { publishExercise } from "@/features/content/publish-exercise";
import type { StructuredExerciseImport } from "@/features/exercises/contracts/types";
import { isDigitalListeningEnabled } from "@/features/exercises/listening/rollout";
import { isDigitalReadingEnabled } from "@/features/exercises/reading/rollout";

const RUN = process.env.E2E_AUTH === "1";
const PASSWORD = "e2e-rollout-password-1";

const VALID_PNG_BYTES = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

function admin() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function createSilentWavBuffer(durationSeconds = 4, sampleRate = 8000): Buffer {
  const numSamples = durationSeconds * sampleRate;
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(dataSize, 40);
  return buf;
}

test.describe("B1 Preliminary full rollout acceptance and isolation", () => {
  test.skip(!RUN, "Set E2E_AUTH=1 to run full B1 rollout acceptance E2E");

  const stamp = randomUUID();
  const shortStamp = stamp.slice(0, 6);
  const courseSlug = `e2e-b1-rollout-${stamp}`;
  const courseName = `E2E B1 Rollout ${shortStamp}`;
  const vocabTitle = `Rollout Colours ${shortStamp}`;
  const learnTitle = `Rollout Grammar Learn ${shortStamp}`;
  const bankTitle = `Rollout Grammar Bank ${shortStamp}`;
  const readingTitle = `Rollout Reading ${shortStamp}`;
  const readingSlug = `e2e-rollout-reading-${stamp}`;
  const listeningTitle = `Rollout Listening ${shortStamp}`;
  const listeningSlug = `e2e-rollout-listening-${stamp}`;
  const dictationAudioKey = `courses/${courseSlug}/LISTENING/e2e-rollout-dictation-${stamp}/audio/${randomUUID()}.wav`;

  let teacherId = "";
  let learnerAId = "";
  let learnerBId = "";
  let learnerAEmail = "";
  let learnerBEmail = "";
  let courseId = "";

  const createdSkillIds: string[] = [];
  let vocabDeckId = "";
  let grammarLearnId = "";
  let grammarBankId = "";
  let readingId = "";
  let listeningId = "";
  let legacyDictationId = "";
  let legacyAttemptId = "";
  const createdAssetIds: string[] = [];

  test.beforeAll(async () => {
    const db = admin();
    const prefix = process.env.E2E_EMAIL_PREFIX ?? "e2e-";
    if (prefix.length < 4 || !/[-_.+]$/.test(prefix)) throw new Error("Unsafe E2E_EMAIL_PREFIX");

    const tRes = await db.auth.admin.createUser({
      email: `${prefix}rollout-teacher-${stamp}@example.com`,
      password: PASSWORD,
      email_confirm: true,
    });
    if (tRes.error || !tRes.data.user) throw tRes.error ?? new Error("No teacher");
    teacherId = tRes.data.user.id;
    await db.from("profiles").update({ role: "teacher" }).eq("id", teacherId);

    learnerAEmail = `${prefix}rollout-a-${stamp}@example.com`;
    const aRes = await db.auth.admin.createUser({
      email: learnerAEmail,
      password: PASSWORD,
      email_confirm: true,
    });
    if (aRes.error || !aRes.data.user) throw aRes.error ?? new Error("No learner A");
    learnerAId = aRes.data.user.id;

    learnerBEmail = `${prefix}rollout-b-${stamp}@example.com`;
    const bRes = await db.auth.admin.createUser({
      email: learnerBEmail,
      password: PASSWORD,
      email_confirm: true,
    });
    if (bRes.error || !bRes.data.user) throw bRes.error ?? new Error("No learner B");
    learnerBId = bRes.data.user.id;

    const course = await db
      .from("courses")
      .insert({ slug: courseSlug, name: courseName, level: "B1", is_published: true })
      .select("id")
      .single();
    if (course.error) throw course.error;
    courseId = course.data.id;

    const skillMap = new Map<string, string>();
    for (const [code, name] of [
      ["VOCABULARY", "Vocabulary"],
      ["GRAMMAR", "Grammar"],
      ["READING", "Reading"],
      ["LISTENING", "Listening"],
    ] as const) {
      const existing = await db.from("skills").select("id").eq("code", code).maybeSingle();
      let skillId = existing.data?.id ?? "";
      if (!skillId) {
        const created = await db.from("skills").insert({ code, name }).select("id").single();
        if (created.error) throw created.error;
        skillId = created.data.id;
        createdSkillIds.push(skillId);
      }
      skillMap.set(code, skillId);
      const link = await db.from("course_skills").insert({ course_id: courseId, skill_id: skillId });
      if (link.error) throw link.error;
    }

    await db.from("teacher_courses").insert({ teacher_id: teacherId, course_id: courseId });
    await db.from("enrollments").insert([
      { user_id: learnerAId, course_id: courseId, status: "active" },
      { user_id: learnerBId, course_id: courseId, status: "active" },
    ]);

    const contentRoot = join(process.cwd(), "content", "b1-preliminary");

    // 1. Vocabulary deck (2 distinct cards for concise rollout coverage).
    const vocab = JSON.parse(
      readFileSync(join(contentRoot, "vocabulary", "vocab-topic-02-colours.json"), "utf8"),
    ) as StructuredExerciseImport;
    vocab.courseSlug = courseSlug;
    vocab.slug = `e2e-rollout-vocab-${stamp}`;
    vocab.title = vocabTitle;
    vocab.items = vocab.items.slice(0, 2).map((item, idx) => ({ ...item, position: idx + 1 }));
    vocabDeckId = (await importExerciseDraft(db, vocab, { id: teacherId, role: "teacher" })).exerciseId;
    await publishExercise(db, vocabDeckId, { id: teacherId, role: "teacher" });

    // 2. Grammar Learn & Exercise Bank.
    const grammarLearn = JSON.parse(
      readFileSync(join(contentRoot, "grammar", "relative-clauses-learn.json"), "utf8"),
    ) as StructuredExerciseImport;
    const grammarBank = JSON.parse(
      readFileSync(join(contentRoot, "grammar", "relative-clauses-bank.json"), "utf8"),
    ) as StructuredExerciseImport;
    const learnSlug = `e2e-rollout-g-learn-${stamp}`;
    const bankSlug = `e2e-rollout-g-bank-${stamp}`;
    grammarLearn.courseSlug = courseSlug;
    grammarLearn.slug = learnSlug;
    grammarLearn.title = learnTitle;
    grammarLearn.settings = { ...grammarLearn.settings, linkedBankSlug: bankSlug };
    grammarBank.courseSlug = courseSlug;
    grammarBank.slug = bankSlug;
    grammarBank.title = bankTitle;
    grammarBank.settings = { ...grammarBank.settings, linkedLessonSlug: learnSlug };
    grammarLearnId = (await importExerciseDraft(db, grammarLearn, { id: teacherId, role: "teacher" })).exerciseId;
    await publishExercise(db, grammarLearnId, { id: teacherId, role: "teacher" });
    grammarBankId = (await importExerciseDraft(db, grammarBank, { id: teacherId, role: "teacher" })).exerciseId;
    await publishExercise(db, grammarBankId, { id: teacherId, role: "teacher" });

    // 3. Reading Test 1.
    const reading = JSON.parse(
      readFileSync(join(contentRoot, "reading", "reading-test-01.json"), "utf8"),
    ) as StructuredExerciseImport;
    reading.courseSlug = courseSlug;
    reading.slug = readingSlug;
    reading.title = readingTitle;
    readingId = (await importExerciseDraft(db, reading, { id: teacherId, role: "teacher" })).exerciseId;
    await publishExercise(db, readingId, { id: teacherId, role: "teacher" });

    // 4. Listening Test 1 with isolated ready media rows.
    const listening = JSON.parse(
      readFileSync(join(contentRoot, "listening", "listening-test-01.json"), "utf8"),
    ) as StructuredExerciseImport;
    listening.courseSlug = courseSlug;
    listening.slug = listeningSlug;
    listening.title = listeningTitle;
    const mediaRows: Array<{
      object_key: string;
      mime_type: string;
      asset_kind: "audio" | "image";
      size_bytes: number;
      duration_ms: number | null;
      upload_state: "ready";
      created_by: string;
    }> = [];
    for (const part of listening.parts) {
      const key = `courses/${courseSlug}/LISTENING/${listeningSlug}/audio/${randomUUID()}.mp3`;
      part.audioObjectKey = key;
      mediaRows.push({
        object_key: key,
        mime_type: "audio/mpeg",
        asset_kind: "audio",
        size_bytes: 32000,
        duration_ms: 4000,
        upload_state: "ready",
        created_by: teacherId,
      });
    }
    for (const item of listening.items) {
      if (item.content.kind === "single_choice") {
        for (const opt of item.content.options) {
          if (opt.imageObjectKey) {
            const key = `courses/${courseSlug}/LISTENING/${listeningSlug}/images/${randomUUID()}.png`;
            opt.imageObjectKey = key;
            mediaRows.push({
              object_key: key,
              mime_type: "image/png",
              asset_kind: "image",
              size_bytes: VALID_PNG_BYTES.byteLength,
              duration_ms: null,
              upload_state: "ready",
              created_by: teacherId,
            });
          }
        }
      }
    }
    const insertedMedia = await db.from("media_assets").insert(mediaRows).select("id");
    if (insertedMedia.error) throw insertedMedia.error;
    createdAssetIds.push(...(insertedMedia.data ?? []).map((r) => r.id));
    listeningId = (await importExerciseDraft(db, listening, { id: teacherId, role: "teacher" })).exerciseId;
    const pubListening = await db.from("exercises").update({ is_published: true }).eq("id", listeningId);
    if (pubListening.error) throw pubListening.error;

    // 5. Legacy Dictation + pre-existing historical attempt for Learner A.
    const dictAsset = await db
      .from("media_assets")
      .insert({
        object_key: dictationAudioKey,
        mime_type: "audio/wav",
        asset_kind: "audio",
        size_bytes: 16000,
        duration_ms: 2000,
        upload_state: "ready",
        created_by: teacherId,
      })
      .select("id")
      .single();
    if (dictAsset.error) throw dictAsset.error;
    createdAssetIds.push(dictAsset.data.id);

    const dictSeg = await db
      .from("media_segments")
      .insert({
        media_asset_id: dictAsset.data.id,
        position: 1,
        start_ms: 0,
        end_ms: 2000,
      })
      .select("id")
      .single();
    if (dictSeg.error) throw dictSeg.error;

    const dictEx = await db
      .from("exercises")
      .insert({
        course_id: courseId,
        skill_id: skillMap.get("LISTENING")!,
        created_by: teacherId,
        slug: `e2e-rollout-dictation-${stamp}`,
        title: "Legacy Dictation Exercise",
        exercise_type: "dictation",
        instructions: "Listen and transcribe the sentence.",
        source_provider: "original",
        permission_status: "owned",
        is_published: false,
      })
      .select("id")
      .single();
    if (dictEx.error) throw dictEx.error;
    legacyDictationId = dictEx.data.id;

    const dictItem = await db
      .from("exercise_items")
      .insert({
        exercise_id: legacyDictationId,
        position: 1,
        item_kind: "question",
        media_segment_id: dictSeg.data.id,
        content: {},
      })
      .select("id")
      .single();
    if (dictItem.error) throw dictItem.error;

    const dictKey = await db.from("answer_keys").insert({
      exercise_item_id: dictItem.data.id,
      answer: { transcript: "Hello world." },
      scoring_config: { mode: "word_accuracy", ignoreCase: true, ignorePunctuation: true },
    });
    if (dictKey.error) throw dictKey.error;

    const pubDict = await db.from("exercises").update({ is_published: true }).eq("id", legacyDictationId);
    if (pubDict.error) throw pubDict.error;

    const legacyAttempt = await db
      .from("attempts")
      .insert({
        user_id: learnerAId,
        exercise_id: legacyDictationId,
        course_id: courseId,
        score: 2,
        max_score: 2,
        submitted_at: new Date(Date.now() - 60_000).toISOString(),
        is_completed: true,
        review_unlocked: true,
      })
      .select("id")
      .single();
    if (legacyAttempt.error) throw legacyAttempt.error;
    legacyAttemptId = legacyAttempt.data.id;

    const legacyAns = await db.from("attempt_answers").insert({
      attempt_id: legacyAttemptId,
      exercise_item_id: dictItem.data.id,
      response: { text: "Hello world." },
      is_correct: true,
      score: 1,
      feedback: null,
    });
    if (legacyAns.error) throw legacyAns.error;

    await db.from("attempt_item_reviews").insert({
      attempt_id: legacyAttemptId,
      exercise_item_id: dictItem.data.id,
      feedback: [{ type: "correct", expected: "Hello" }, { type: "correct", expected: "world." }],
    });
  });

  test.afterAll(async () => {
    const db = admin();
    for (const uid of [learnerAId, learnerBId].filter(Boolean)) {
      await db.from("study_completions").delete().eq("user_id", uid);
      await db.from("attempts").delete().eq("user_id", uid);
    }
    for (const exId of [vocabDeckId, grammarLearnId, grammarBankId, readingId, listeningId, legacyDictationId].filter(Boolean)) {
      await db.from("exercises").delete().eq("id", exId);
    }
    if (createdAssetIds.length) await db.from("media_assets").delete().in("id", createdAssetIds);
    if (courseId) await db.from("courses").delete().eq("id", courseId);
    if (createdSkillIds.length) await db.from("skills").delete().in("id", createdSkillIds);
    for (const uid of [learnerAId, learnerBId, teacherId].filter(Boolean)) {
      await db.auth.admin.deleteUser(uid);
    }
  });

  test("navigates all 4 B1 skills, preserves legacy dictation & dashboard accuracy, and isolates learners", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const wavBytes = createSilentWavBuffer(4);
    await page.route(new RegExp(`(${listeningSlug}|${courseSlug}).*\\.png(\\?|$)`, "i"), async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "image/png",
        headers: { "Content-Length": String(VALID_PNG_BYTES.byteLength), "Access-Control-Allow-Origin": "*" },
        body: VALID_PNG_BYTES,
      });
    });
    await page.route(new RegExp(`(${listeningSlug}|${courseSlug}).*\\.(mp3|wav)(\\?|$)`, "i"), async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "audio/wav",
        headers: { "Accept-Ranges": "bytes", "Content-Length": String(wavBytes.length), "Access-Control-Allow-Origin": "*" },
        body: wavBytes,
      });
    });

    // Sign in as Learner A.
    await page.goto("/login");
    await page.getByLabel("Email").fill(learnerAEmail);
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });

    // 1. Legacy Dictation historical attempt already visible on dashboard/history (100% accuracy).
    const progressCard = page.getByRole("region", { name: "Learning progress" });
    await expect(progressCard).toContainText("100%");

    // 2. Browse /learn -> course -> all 4 skill pages.
    await page.goto("/learn");
    await page.locator("article", { hasText: courseName }).getByRole("link", { name: /Open course/ }).click();
    await expect(page).toHaveURL(new RegExp(`/learn/courses/${courseSlug}$`));
    for (const skillName of ["Vocabulary", "Grammar", "Reading", "Listening"]) {
      await expect(page.getByRole("link", { name: new RegExp(skillName) })).toBeVisible();
    }

    // 3. Vocabulary: keyboard Flashcards + verify dashboard accuracy stays 100% (uninflated).
    await page.goto(`/learn/courses/${courseSlug}/VOCABULARY`);
    await expect(page.getByRole("link", { name: "Choose the meaning" }).first()).toBeVisible();
    await page.goto(`/learn/exercises/${vocabDeckId}?mode=flashcards`);
    await expect(page.getByText("Card 1 of 2")).toBeVisible();
    await expect(async () => {
      await page.keyboard.press("Space");
      await expect(page.getByRole("button", { name: "Know it (1)" })).toBeVisible({ timeout: 500 });
    }).toPass({ timeout: 10_000 });
    await page.keyboard.press("1");
    await expect(page.getByText("Card 2 of 2")).toBeVisible();
    await page.keyboard.press("Space");
    await expect(page.getByRole("button", { name: "Know it (1)" })).toBeVisible();
    await page.keyboard.press("1");
    await expect(page.getByRole("heading", { name: "Batch complete" })).toBeVisible();

    await page.goto("/dashboard");
    await expect(page.getByRole("region", { name: "Learning progress" })).toContainText("100%");

    // 4. Grammar: Learn checkpoint -> follow direct Exercise bank link.
    await page.goto(`/learn/exercises/${grammarLearnId}`);
    await page.getByRole("button", { name: "Mark theory read" }).click();
    const fieldsets = page.locator("fieldset");
    await fieldsets.nth(0).getByRole("radio", { name: "B. whose" }).check();
    await fieldsets.nth(1).getByRole("radio", { name: "B. The town in which my parents live is peaceful." }).check();
    await fieldsets.nth(2).getByRole("radio", { name: "A. who" }).check();
    await fieldsets.nth(3).getByRole("radio", { name: "C. to get" }).check();
    await page.getByPlaceholder("Type one word...").fill("where");
    await page.getByRole("button", { name: "Submit checkpoint" }).click();
    await expect(page.getByText("Checkpoint saved: 5 / 5")).toBeVisible();

    await page.getByRole("link", { name: /Open full Exercise bank/ }).first().click();
    await expect(page).toHaveURL(new RegExp(`/learn/exercises/${grammarBankId}$`));

    // 5. Reading: answer Q1, submit explicitly and record Learner A's attempt URL.
    await page.goto(`/learn/exercises/${readingId}`);
    await page.getByLabel(/Duration in minutes/).fill("30");
    const digital = isDigitalReadingEnabled(readingSlug);
    await page.getByRole("button", { name: digital ? "Open paper" : "Start test" }).click();
    if (!digital) await page.getByRole("button", { name: /Start part/ }).click();
    await page.getByRole(digital ? "radio" : "button", { name: /Anton has to check his sister knows about the arrangements for getting home\./ }).click();
    await page.getByRole("button", { name: /Review (and|&) submit/ }).click();
    await page.getByRole("button", { name: "Submit test" }).click();
    await page.getByRole("link", { name: "View latest result" }).click();
    await expect(page).toHaveURL(/\/history\/[a-f0-9-]+$/);
    const resultStimulus = page.locator("details").filter({ hasText: "Part 1: Signs, Notices & Short Messages" });
    await expect(resultStimulus).toBeVisible();
    await resultStimulus.locator("summary").click();
    await expect(resultStimulus).toContainText("From: Mum · To: Anton");
    const firstAnswer = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Item 1", exact: true }) });
    await expect(firstAnswer.getByText("A. Anton has to check his sister knows about the arrangements for getting home.", { exact: true })).toHaveCount(2);
    const learnerAReadingHistoryUrl = page.url();
    const learnerAReadingAttemptId = learnerAReadingHistoryUrl.split("/").pop()!;

    // 6. Listening (mobile width 375x812): digital or legacy flow + Legacy Dictation visible.
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(`/learn/courses/${courseSlug}/LISTENING`);
    await expect(page.getByText("Legacy Dictation Exercise")).toBeVisible();
    await expect(page.getByText(listeningTitle)).toBeVisible();

    await page.goto(`/learn/exercises/${listeningId}`);
    if (isDigitalListeningEnabled(listeningSlug)) {
      await page.getByRole("button", { name: "Play" }).click();
      await page.getByRole("button", { name: /^Part 3/ }).click();
      await page.getByTestId("gap-input-18").fill("six");
      await expect(page.getByTestId("gap-input-18")).toHaveValue("six");
      await expect(page.getByRole("heading", { name: "The recording has ended" })).toBeVisible({
        timeout: 35_000,
      });
      await page.getByRole("button", { name: "Submit test" }).click();
      await expect(page.getByTestId("paper-total-score")).toContainText("1 / 25");
    } else {
      await page.getByLabel(/Untimed practice/).check();
      await page.getByRole("button", { name: "Start test" }).click();
      await page.getByRole("button", { name: "Play" }).click();
      await page.getByRole("button", { name: "Stop" }).click();
      await page.getByRole("button", { name: /Part 3: Questions 14–19/ }).click();
      await page.getByLabel(/Maximum number of players/).fill("six");
      await page.getByRole("button", { name: "Submit test" }).first().click();
      await expect(page.getByText("1 / 25")).toBeVisible();
    }

    // Check /history lists both Legacy Dictation attempt and new attempts.
    await page.goto("/history");
    await expect(page.getByText("Legacy Dictation Exercise")).toBeVisible();
    await expect(page.getByText(listeningTitle)).toBeVisible();

    // Check Legacy Dictation existing attempt page still renders cleanly.
    await page.goto(`/history/${legacyAttemptId}`);
    await expect(page.getByText("Legacy Dictation Exercise")).toBeVisible();

    // 7. Two-learner isolation & anon/authenticated RLS verification.
    await page.context().clearCookies();
    await page.goto("/login");
    await page.getByLabel("Email").fill(learnerBEmail);
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });

    await page.goto(`/history/${learnerAReadingAttemptId}`);
    await expect(page.getByRole("heading", { name: /back on track|404/i })).toBeVisible();
    await expect(page.getByText("Anton")).toHaveCount(0);

    // Direct Supabase RLS checks as anon and authenticated Learner B.
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;

    const anonClient = createClient(url, anonKey, { auth: { persistSession: false } });
    const anonAttempts = await anonClient.from("attempts").select("id").eq("id", learnerAReadingAttemptId);
    expect(anonAttempts.data ?? []).toHaveLength(0);
    const anonKeys = await anonClient.from("answer_keys").select("id");
    expect(anonKeys.data ?? []).toHaveLength(0);

    const bClient = createClient(url, anonKey, { auth: { persistSession: false } });
    const signInB = await bClient.auth.signInWithPassword({ email: learnerBEmail, password: PASSWORD });
    expect(signInB.error).toBeNull();
    const bReadA = await bClient.from("attempts").select("id").eq("id", learnerAReadingAttemptId);
    expect(bReadA.data ?? []).toHaveLength(0);
    const bReadAnswers = await bClient
      .from("attempt_answers")
      .select("id")
      .eq("attempt_id", learnerAReadingAttemptId);
    expect(bReadAnswers.data ?? []).toHaveLength(0);
    const bReadKeys = await bClient.from("answer_keys").select("id");
    expect(bReadKeys.data ?? []).toHaveLength(0);
  });
});

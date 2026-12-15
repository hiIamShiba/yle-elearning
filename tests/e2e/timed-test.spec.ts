import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import { importExerciseDraft } from "@/features/content/import-exercise";
import { publishExercise } from "@/features/content/publish-exercise";
import type { StructuredExerciseImport } from "@/features/exercises/contracts/types";

const RUN = process.env.E2E_AUTH === "1";
const PASSWORD = "e2e-timed-password-1";

function admin() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function createSilentWavBuffer(durationSeconds = 2, sampleRate = 8000): Buffer {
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

test.describe("timed reading and listening test runner", () => {
  test.skip(!RUN, "Set E2E_AUTH=1 to run timed test E2E against a local project");

  const stamp = randomUUID();
  const courseSlug = `e2e-timed-${stamp}`;
  let teacherId = "";
  let studentId = "";
  let studentEmail = "";
  let courseId = "";
  let readingSkillId = "";
  let listeningSkillId = "";
  let createdReadingSkill = false;
  let createdListeningSkill = false;
  let readingExerciseId = "";
  let listeningExerciseId = "";
  const createdAssetIds: string[] = [];

  test.beforeAll(async () => {
    const db = admin();
    const prefix = process.env.E2E_EMAIL_PREFIX ?? "e2e-";
    if (prefix.length < 4 || !/[-_.+]$/.test(prefix)) throw new Error("Unsafe E2E_EMAIL_PREFIX");

    const tRes = await db.auth.admin.createUser({
      email: `${prefix}timed-teacher-${stamp}@example.com`,
      password: PASSWORD,
      email_confirm: true,
    });
    if (tRes.error || !tRes.data.user) throw tRes.error ?? new Error("No teacher");
    teacherId = tRes.data.user.id;
    await db.from("profiles").update({ role: "teacher" }).eq("id", teacherId);

    studentEmail = `${prefix}timed-student-${stamp}@example.com`;
    const sRes = await db.auth.admin.createUser({
      email: studentEmail,
      password: PASSWORD,
      email_confirm: true,
    });
    if (sRes.error || !sRes.data.user) throw sRes.error ?? new Error("No student");
    studentId = sRes.data.user.id;

    const course = await db
      .from("courses")
      .insert({ slug: courseSlug, name: "E2E Timed Test Course", is_published: true })
      .select("id")
      .single();
    if (course.error) throw course.error;
    courseId = course.data.id;

    for (const [code, name, isReading] of [
      ["READING", "Reading", true],
      ["LISTENING", "Listening", false],
    ] as const) {
      const existing = await db.from("skills").select("id").eq("code", code).maybeSingle();
      let skillId = existing.data?.id ?? "";
      if (!skillId) {
        const created = await db.from("skills").insert({ code, name }).select("id").single();
        if (created.error) throw created.error;
        skillId = created.data.id;
        if (isReading) createdReadingSkill = true;
        else createdListeningSkill = true;
      }
      if (isReading) readingSkillId = skillId;
      else listeningSkillId = skillId;

      const link = await db.from("course_skills").insert({ course_id: courseId, skill_id: skillId });
      if (link.error) throw link.error;
    }

    await db.from("teacher_courses").insert({ teacher_id: teacherId, course_id: courseId });
    await db.from("enrollments").insert({ user_id: studentId, course_id: courseId, status: "active" });

    const fixturesDir = join(process.cwd(), "src", "features", "exercises", "contracts", "fixtures");
    const readingFixture = JSON.parse(
      readFileSync(join(fixturesDir, "reading-test.example.json"), "utf8"),
    ) as StructuredExerciseImport;
    readingFixture.courseSlug = courseSlug;
    readingFixture.slug = `e2e-timed-reading-${stamp}`;

    const importedReading = await importExerciseDraft(db, readingFixture, { id: teacherId, role: "teacher" });
    readingExerciseId = importedReading.exerciseId;
    await publishExercise(db, readingExerciseId, { id: teacherId, role: "teacher" });

    // Prepare ready private R2 asset rows for listening test parts.
    const listeningFixture = JSON.parse(
      readFileSync(join(fixturesDir, "listening-test.example.json"), "utf8"),
    ) as StructuredExerciseImport;
    listeningFixture.courseSlug = courseSlug;
    listeningFixture.slug = `e2e-timed-listening-${stamp}`;
    // Remove imageObjectKeys from E2E fixture or pre-register them as ready assets too.
    const audio1Key = `courses/${courseSlug}/LISTENING/${listeningFixture.slug}/audio/${randomUUID()}.mp3`;
    const audio2Key = `courses/${courseSlug}/LISTENING/${listeningFixture.slug}/audio/${randomUUID()}.mp3`;
    listeningFixture.parts[0].audioObjectKey = audio1Key;
    listeningFixture.parts[1].audioObjectKey = audio2Key;
    for (const option of listeningFixture.items[0].content.kind === "single_choice"
      ? listeningFixture.items[0].content.options
      : []) {
      delete option.imageObjectKey;
    }

    for (const [key, durationMs] of [
      [audio1Key, 2000],
      [audio2Key, 2000],
    ] as const) {
      const assetInsert = await db
        .from("media_assets")
        .insert({
          object_key: key,
          mime_type: "audio/mpeg",
          asset_kind: "audio",
          size_bytes: 12000,
          duration_ms: durationMs,
          upload_state: "ready",
          created_by: teacherId,
        })
        .select("id")
        .single();
      if (assetInsert.error) throw assetInsert.error;
      createdAssetIds.push(assetInsert.data.id);
    }

    const importedListening = await importExerciseDraft(db, listeningFixture, {
      id: teacherId,
      role: "teacher",
    });
    listeningExerciseId = importedListening.exerciseId;
    const pubListening = await db
      .from("exercises")
      .update({ is_published: true })
      .eq("id", listeningExerciseId);
    if (pubListening.error) throw pubListening.error;
  });

  test.afterAll(async () => {
    const db = admin();
    if (studentId) await db.from("attempts").delete().eq("user_id", studentId);
    for (const id of [readingExerciseId, listeningExerciseId].filter(Boolean)) {
      await db.from("exercises").delete().eq("id", id);
    }
    if (createdAssetIds.length) {
      await db.from("media_assets").delete().in("id", createdAssetIds);
    }
    if (courseId) await db.from("courses").delete().eq("id", courseId);
    if (createdReadingSkill && readingSkillId) await db.from("skills").delete().eq("id", readingSkillId);
    if (createdListeningSkill && listeningSkillId) await db.from("skills").delete().eq("id", listeningSkillId);
    if (studentId) await db.auth.admin.deleteUser(studentId);
    if (teacherId) await db.auth.admin.deleteUser(teacherId);
  });

  test("validates duration, auto-saves across parts, recovers deadline & answers after reload, and plays/stops listening audio per part", async ({
    page,
  }) => {
    const wavBytes = createSilentWavBuffer(10);
    await page.route(/\.mp3(\?|$)/i, async (route) => {
      const rangeHeader = route.request().headers()["range"];
      if (rangeHeader) {
        const match = /bytes=(\d+)-(\d*)/.exec(rangeHeader);
        if (match) {
          const start = Number(match[1]);
          const end = match[2] ? Math.min(Number(match[2]), wavBytes.length - 1) : wavBytes.length - 1;
          const slice = wavBytes.subarray(start, end + 1);
          await route.fulfill({
            status: 206,
            contentType: "audio/wav",
            headers: {
              "Accept-Ranges": "bytes",
              "Content-Range": `bytes ${start}-${end}/${wavBytes.length}`,
              "Content-Length": String(slice.length),
              "Access-Control-Allow-Origin": "*",
            },
            body: slice,
          });
          return;
        }
      }
      await route.fulfill({
        status: 200,
        contentType: "audio/wav",
        headers: {
          "Accept-Ranges": "bytes",
          "Content-Length": String(wavBytes.length),
          "Access-Control-Allow-Origin": "*",
        },
        body: wavBytes,
      });
    });

    await page.goto("/login");
    await page.getByLabel("Email").fill(studentEmail);
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });

    // 1. Timed Reading Test setup validation, cross-part save, reload recovery, and manual submit.
    await page.goto(`/learn/exercises/${readingExerciseId}`);
    await expect(page.getByRole("heading", { name: "Example Reading Test" })).toBeVisible();
    await expect(page.getByText(/3 parts · 3 questions/)).toBeVisible();

    const durationInput = page.getByLabel(/Duration in minutes/);
    await durationInput.fill("999");
    await page.getByRole("button", { name: "Start test" }).click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText("between 1 and 90 minutes");

    await durationInput.fill("5");
    await page.getByRole("button", { name: "Start test" }).click();
    await expect(page.getByLabel("Time remaining")).toContainText("Time remaining:");

    await page.getByLabel("B. Turn off phone sounds and avoid bringing food.").check();
    await page.getByRole("button", { name: /Part 2: Matching Clubs/ }).click();
    await page.getByLabel(/Minh enjoys drawing/).selectOption("club-b");
    await expect(page.getByText("Answers saved")).toBeVisible();

    // Reload recovers the active timer deadline and previously saved answers.
    await page.reload();
    await expect(page.getByLabel("Time remaining")).toContainText("Time remaining:");
    await expect(page.getByRole("button", { name: /Part 1: Notices \(1\/1\)/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /Part 2: Matching Clubs \(1\/1\)/ })).toBeVisible();

    await page.getByRole("button", { name: /Part 6: Open Cloze/ }).click();
    await page.getByLabel(/Gap \(1\)/).fill("up");
    await page.getByRole("button", { name: "Submit test" }).first().click();

    await expect(page.getByText("3 / 3")).toBeVisible();
    await expect(page.getByText("Answered: 3 · Unanswered: 0")).toBeVisible();

    // 2. Untimed Listening Test audio controls, part switching, and unanswered breakdown.
    await page.goto(`/learn/exercises/${listeningExerciseId}`);
    await expect(page.getByRole("heading", { name: "Example Listening Test" })).toBeVisible();
    await page.getByLabel(/Untimed practice/).check();
    await page.getByRole("button", { name: "Start test" }).click();
    await expect(page.getByText("Untimed practice")).toBeVisible();

    const playBtn = page.getByRole("button", { name: "Play" });
    const pauseBtn = page.getByRole("button", { name: "Pause" });
    const stopBtn = page.getByRole("button", { name: "Stop" });

    await expect(playBtn).toBeEnabled();
    await playBtn.click();
    await expect(pauseBtn).toBeEnabled();
    await pauseBtn.click();
    await expect(playBtn).toBeEnabled();
    await expect(stopBtn).toBeEnabled();
    await stopBtn.click();
    await expect(stopBtn).toBeDisabled();

    await page.getByLabel("A. A blue backpack").check();
    await page.getByRole("button", { name: /Part 3: Gap fill/ }).click();
    await expect(page.getByRole("button", { name: "Stop" })).toBeDisabled();

    // Leave Part 3 gap unanswered and submit.
    await page.getByRole("button", { name: "Submit test" }).first().click();
    await expect(page.getByText("1 / 2")).toBeVisible();
    await expect(page.getByText("Answered: 1 · Unanswered: 1")).toBeVisible();
    await expect(page.getByText("Unanswered", { exact: true }).first()).toBeVisible();
  });

  test("reloads revised questions and resumes the replacement attempt in a stale tab", async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto("/login");
    await page.getByLabel("Email").fill(studentEmail);
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
    const path = `/learn/exercises/${readingExerciseId}`;
    await page.goto(path);
    const start = page.getByRole("button", { name: "Start test" });
    const setup = await page.context().newPage();
    await setup.goto(path);
    const staleStart = setup.getByRole("button", { name: "Start test" });
    await expect(staleStart).toBeVisible();
    await start.click();
    const original = /What must visitors do in the Quiet Study Room/;
    await expect(page.getByText(original)).toBeVisible();
    const other = await page.context().newPage();
    await other.goto(path);
    await expect(other.getByText(original)).toBeVisible();

    const db = admin();
    const draft = await db.from("exercises").update({ is_published: false }).eq("id", readingExerciseId);
    if (draft.error) throw draft.error;
    const item = await db
      .from("exercise_items")
      .select("id, content")
      .eq("exercise_id", readingExerciseId)
      .eq("position", 1)
      .single();
    if (item.error) throw item.error;
    const revised = "Which rule applies to library visitors?";
    const edit = await db
      .from("exercise_items")
      .update({ content: { ...item.data.content, stem: revised } })
      .eq("id", item.data.id);
    if (edit.error) throw edit.error;
    await publishExercise(db, readingExerciseId, { id: teacherId, role: "teacher" });

    // Starting from an old setup must reload without replacing the obsolete draft or starting a timer.
    await staleStart.click();
    await expect(setup.getByText(/updated after your attempt started/)).toBeVisible({ timeout: 15_000 });
    await setup.close();

    await page.getByLabel(/Leave their phones/).check();
    await expect(page.getByText(/updated after your attempt started/)).toBeVisible({ timeout: 15_000 });
    await start.click();
    await expect(page.getByText(revised)).toBeVisible();
    await page.getByLabel(/Turn off phone sounds/).check();
    await expect(page.getByText("Answers saved")).toBeVisible();

    await other.getByLabel(/Leave their phones/).check();
    await expect(other.getByText(revised)).toBeVisible({ timeout: 15_000 });
    await expect(other.getByLabel(/Turn off phone sounds/)).toBeChecked();
    await other.close();
  });
});

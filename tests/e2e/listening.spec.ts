import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import { importExerciseDraft } from "@/features/content/import-exercise";
import type { StructuredExerciseImport } from "@/features/exercises/contracts/types";

const RUN = process.env.E2E_AUTH === "1";
const PASSWORD = "e2e-listening-password-1";

// Minimal 1x1 valid transparent PNG.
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

test.describe("L01 listening paper end-to-end flow", () => {
  test.skip(!RUN, "Set E2E_AUTH=1 to run listening paper E2E against a local project");

  const stamp = randomUUID();
  const courseSlug = `e2e-listening-${stamp}`;
  const exerciseSlug = `e2e-listening-paper-${stamp}`;
  let teacherId = "";
  let studentId = "";
  let studentEmail = "";
  let courseId = "";
  let skillId = "";
  let createdListeningSkill = false;
  let exerciseId = "";
  let part3AudioKeySegment = "";
  const createdAssetIds: string[] = [];

  test.beforeAll(async () => {
    const db = admin();
    const prefix = process.env.E2E_EMAIL_PREFIX ?? "e2e-";
    if (prefix.length < 4 || !/[-_.+]$/.test(prefix)) throw new Error("Unsafe E2E_EMAIL_PREFIX");

    const tRes = await db.auth.admin.createUser({
      email: `${prefix}listening-teacher-${stamp}@example.com`,
      password: PASSWORD,
      email_confirm: true,
    });
    if (tRes.error || !tRes.data.user) throw tRes.error ?? new Error("No teacher");
    teacherId = tRes.data.user.id;
    await db.from("profiles").update({ role: "teacher" }).eq("id", teacherId);

    studentEmail = `${prefix}listening-student-${stamp}@example.com`;
    const sRes = await db.auth.admin.createUser({
      email: studentEmail,
      password: PASSWORD,
      email_confirm: true,
    });
    if (sRes.error || !sRes.data.user) throw sRes.error ?? new Error("No student");
    studentId = sRes.data.user.id;

    const course = await db
      .from("courses")
      .insert({ slug: courseSlug, name: "E2E Listening Paper Course", is_published: true })
      .select("id")
      .single();
    if (course.error) throw course.error;
    courseId = course.data.id;

    const existingSkill = await db.from("skills").select("id").eq("code", "LISTENING").maybeSingle();
    if (existingSkill.data) {
      skillId = existingSkill.data.id;
    } else {
      const createdSkill = await db.from("skills").insert({ code: "LISTENING", name: "Listening" }).select("id").single();
      if (createdSkill.error) throw createdSkill.error;
      skillId = createdSkill.data.id;
      createdListeningSkill = true;
    }
    const link = await db.from("course_skills").insert({ course_id: courseId, skill_id: skillId });
    if (link.error) throw link.error;

    await db.from("teacher_courses").insert({ teacher_id: teacherId, course_id: courseId });
    await db.from("enrollments").insert({ user_id: studentId, course_id: courseId, status: "active" });

    const paperPath = join(
      process.cwd(),
      "content",
      "b1-preliminary",
      "listening",
      "listening-test-01.json",
    );
    const paper = JSON.parse(readFileSync(paperPath, "utf8")) as StructuredExerciseImport;
    paper.courseSlug = courseSlug;
    paper.slug = exerciseSlug;

    // Remap keys into the isolated E2E namespace and register local ready media_assets rows.
    const assetRows: Array<{
      object_key: string;
      mime_type: string;
      asset_kind: "audio" | "image";
      size_bytes: number;
      duration_ms: number | null;
      upload_state: "ready";
      created_by: string;
    }> = [];

    for (const part of paper.parts) {
      const uid = randomUUID();
      const key = `courses/${courseSlug}/LISTENING/${exerciseSlug}/audio/${uid}.mp3`;
      if (part.partKey === "part-3") {
        part3AudioKeySegment = uid;
      }
      part.audioObjectKey = key;
      assetRows.push({
        object_key: key,
        mime_type: "audio/mpeg",
        asset_kind: "audio",
        size_bytes: 64000,
        duration_ms: 4000,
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
              size_bytes: VALID_PNG_BYTES.byteLength,
              duration_ms: null,
              upload_state: "ready",
              created_by: teacherId,
            });
          }
        }
      }
    }

    const insertedAssets = await db.from("media_assets").insert(assetRows).select("id");
    if (insertedAssets.error) throw insertedAssets.error;
    for (const row of insertedAssets.data ?? []) {
      createdAssetIds.push(row.id);
    }

    const imported = await importExerciseDraft(db, paper, { id: teacherId, role: "teacher" });
    exerciseId = imported.exerciseId;

    const pub = await db.from("exercises").update({ is_published: true }).eq("id", exerciseId);
    if (pub.error) throw pub.error;
  });

  test.afterAll(async () => {
    const db = admin();
    if (studentId) await db.from("attempts").delete().eq("user_id", studentId);
    if (exerciseId) await db.from("exercises").delete().eq("id", exerciseId);
    if (createdAssetIds.length) await db.from("media_assets").delete().in("id", createdAssetIds);
    if (courseId) await db.from("courses").delete().eq("id", courseId);
    if (createdListeningSkill && skillId) await db.from("skills").delete().eq("id", skillId);
    if (studentId) await db.auth.admin.deleteUser(studentId);
    if (teacherId) await db.auth.admin.deleteUser(teacherId);
  });

  test("renders mobile Part 1 picture choices, controls/switches audio, renews expired URL cleanly, and grades gap-fill variants", async ({
    page,
  }) => {
    const wavBytes = createSilentWavBuffer(6);
    let part3AudioRequests = 0;

    await page.route(new RegExp(`${exerciseSlug}/images/.*\\.png(\\?|$)`, "i"), async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "image/png",
        headers: {
          "Content-Length": String(VALID_PNG_BYTES.byteLength),
          "Access-Control-Allow-Origin": "*",
        },
        body: VALID_PNG_BYTES,
      });
    });

    await page.route(new RegExp(`${exerciseSlug}/audio/.*\\.mp3(\\?|$)`, "i"), async (route) => {
      const url = route.request().url();
      if (part3AudioKeySegment && url.includes(part3AudioKeySegment)) {
        part3AudioRequests += 1;
        // Simulate an expired signed URL on first fetch so PartAudioPlayer transparently renews it.
        if (part3AudioRequests === 1) {
          await route.fulfill({ status: 403, body: "Expired" });
          return;
        }
      }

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

    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/login");
    await page.getByLabel("Email").fill(studentEmail);
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });

    await page.goto(`/learn/exercises/${exerciseId}`);
    await expect(page.getByRole("heading", { name: "Listening Practice Test 1" })).toBeVisible();
    await expect(page.getByText(/4 parts · 25 questions/)).toBeVisible();

    await page.getByLabel(/Untimed practice/).check();
    await page.getByRole("button", { name: "Start test" }).click();

    // Check mobile viewport shows Part 1 images cleanly without horizontal overflow.
    const imgs = page.locator("fieldset img");
    await expect(imgs).toHaveCount(21);
    for (let i = 0; i < 3; i++) {
      await expect(imgs.nth(i)).toBeVisible();
      const naturalWidth = await imgs.nth(i).evaluate((el) => (el as HTMLImageElement).naturalWidth);
      expect(naturalWidth).toBeGreaterThan(0);
    }
    const overflowX = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(overflowX).toBe(false);

    // Single player Play -> Pause -> Stop reset on Part 1, plus selecting Q1 picture option A.
    const playBtn = page.getByRole("button", { name: "Play" });
    const pauseBtn = page.getByRole("button", { name: "Pause" });
    const stopBtn = page.getByRole("button", { name: "Stop" });
    await playBtn.click();
    await expect(pauseBtn).toBeEnabled();
    await pauseBtn.click();
    await expect(playBtn).toBeEnabled();
    await stopBtn.click();
    await expect(stopBtn).toBeDisabled();

    await page.getByRole("radio", { name: /Three round burgers/ }).check();

    // Switch to Part 3: stops previous track, first Part 3 fetch 403 triggers transparent renewal.
    await page.getByRole("button", { name: /Part 3: Questions 14–19/ }).click();
    await expect.poll(() => part3AudioRequests).toBeGreaterThanOrEqual(2);
    await expect(page.getByRole("button", { name: "Play" })).toBeEnabled();

    // Answer Part 3 gap Q18 with spelled-out variant "six" (also accepts "6") and Q19.
    await page.getByLabel(/Maximum number of players/).fill("six");
    await page.getByLabel(/Website for more details/).fill("lombardio");

    await page.getByRole("button", { name: "Submit test" }).first().click();
    await expect(page.getByText("3 / 25")).toBeVisible();
    await expect(page.getByText("Answered: 3 · Unanswered: 22")).toBeVisible();

    await page.getByRole("link", { name: "View latest result" }).click();
    await expect(page).toHaveURL(/\/history\/[a-f0-9-]+$/);
    await expect(page.getByText("12%", { exact: true })).toBeVisible();
  });
});

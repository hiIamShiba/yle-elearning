import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";

const RUN = process.env.E2E_AUTH === "1";
const PASSWORD = "e2e-learning-password-1";
const fixture = {
  user: "",
  email: "",
  course: "",
  skill: "",
  exercise: "",
  asset: "",
  segment: "",
  item: "",
  firstAttempt: "",
  latestAttempt: "",
  exerciseVersion: 1,
  slug: `e2e-results-${randomUUID()}`,
  skillCode: `E2E_RESULTS_${randomUUID()}`,
};

function createSilentWavBuffer(durationSeconds = 3): Buffer {
  const sampleRate = 8000;
  const numSamples = sampleRate * durationSeconds;
  const buffer = Buffer.alloc(44 + numSamples);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + numSamples, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16); // PCM chunk size
  buffer.writeUInt16LE(1, 20); // PCM format
  buffer.writeUInt16LE(1, 22); // mono
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate, 28); // byte rate
  buffer.writeUInt16LE(1, 32); // block align
  buffer.writeUInt16LE(8, 34); // 8-bit
  buffer.write("data", 36);
  buffer.writeUInt32LE(numSamples, 40);
  buffer.fill(128, 44); // 8-bit PCM silence
  return buffer;
}

function admin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}

async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(fixture.email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
}

test.describe("saved result shortcut and pending navigation", () => {
  test.skip(!RUN, "Set E2E_AUTH=1 to run result tests against a live project");
  test.describe.configure({ mode: "serial" });

  test.beforeAll(async () => {
    const db = admin();
    const prefix = process.env.E2E_EMAIL_PREFIX ?? "e2e-";
    if (prefix.length < 4 || !/[-_.+]$/.test(prefix)) throw new Error("Unsafe E2E_EMAIL_PREFIX");

    const user = await db.auth.admin.createUser({
      email: `${prefix}results-${randomUUID()}@example.com`,
      password: PASSWORD,
      email_confirm: true,
    });
    if (user.error || !user.data.user) throw user.error ?? new Error("No fixture user");
    fixture.user = user.data.user.id;
    fixture.email = user.data.user.email!;

    const course = await db
      .from("courses")
      .insert({ slug: fixture.slug, name: "E2E result course", is_published: true })
      .select("id")
      .single();
    if (course.error) throw course.error;
    fixture.course = course.data.id;

    const skill = await db
      .from("skills")
      .insert({ code: fixture.skillCode, name: "E2E result skill" })
      .select("id")
      .single();
    if (skill.error) throw skill.error;
    fixture.skill = skill.data.id;

    const courseSkill = await db
      .from("course_skills")
      .insert({ course_id: fixture.course, skill_id: fixture.skill });
    if (courseSkill.error) throw courseSkill.error;

    const enrollment = await db
      .from("enrollments")
      .insert({ user_id: fixture.user, course_id: fixture.course, status: "active" });
    if (enrollment.error) throw enrollment.error;

    const exercise = await db
      .from("exercises")
      .insert({
        course_id: fixture.course,
        skill_id: fixture.skill,
        slug: `${fixture.slug}-exercise`,
        title: "E2E saved result practice",
        exercise_type: "dictation",
        instructions: "Listen and type the sentence.",
        is_published: false,
        created_by: fixture.user,
        permission_status: "owned",
      })
      .select("id")
      .single();
    if (exercise.error) throw exercise.error;
    fixture.exercise = exercise.data.id;

    const asset = await db
      .from("media_assets")
      .insert({
        object_key: `courses/${fixture.slug}/${fixture.skillCode}/audio/${randomUUID()}.wav`,
        created_by: fixture.user,
        mime_type: "audio/wav",
        upload_state: "ready",
        duration_ms: 3000,
      })
      .select("id")
      .single();
    if (asset.error) throw asset.error;
    fixture.asset = asset.data.id;

    const segment = await db
      .from("media_segments")
      .insert({
        media_asset_id: fixture.asset,
        start_ms: 1000,
        end_ms: 2000,
        position: 1,
      })
      .select("id")
      .single();
    if (segment.error) throw segment.error;
    fixture.segment = segment.data.id;

    const item = await db
      .from("exercise_items")
      .insert({
        exercise_id: fixture.exercise,
        position: 1,
        prompt: "Listen for the sentence.",
        content: {},
        media_segment_id: fixture.segment,
      })
      .select("id")
      .single();
    if (item.error) throw item.error;
    fixture.item = item.data.id;

    const key = await db.from("answer_keys").insert({
      exercise_item_id: fixture.item,
      answer: { transcript: "Mina collects blue stones." },
      scoring_config: { mode: "word_accuracy", ignoreCase: true, ignorePunctuation: true },
    });
    if (key.error) throw key.error;

    const published = await db
      .from("exercises")
      .update({ is_published: true })
      .eq("id", fixture.exercise)
      .select("content_revision")
      .single();
    if (published.error) throw published.error;
    fixture.exerciseVersion = published.data.content_revision;

    const first = await db
      .from("attempts")
      .insert({
        user_id: fixture.user,
        exercise_id: fixture.exercise,
        course_id: fixture.course,
        exercise_version: fixture.exerciseVersion,
        started_at: new Date(Date.now() - 120_000).toISOString(),
        submitted_at: new Date(Date.now() - 110_000).toISOString(),
        score: 0.25,
        max_score: 1,
        is_completed: true,
        review_unlocked: true,
      })
      .select("id")
      .single();
    if (first.error) throw first.error;
    fixture.firstAttempt = first.data.id;

    const latest = await db
      .from("attempts")
      .insert({
        user_id: fixture.user,
        exercise_id: fixture.exercise,
        course_id: fixture.course,
        exercise_version: fixture.exerciseVersion,
        started_at: new Date(Date.now() - 60_000).toISOString(),
        submitted_at: new Date(Date.now() - 50_000).toISOString(),
        score: 0.75,
        max_score: 1,
        is_completed: true,
        review_unlocked: true,
      })
      .select("id")
      .single();
    if (latest.error) throw latest.error;
    fixture.latestAttempt = latest.data.id;

    const answer = await db.from("attempt_answers").insert({
      attempt_id: fixture.latestAttempt,
      exercise_item_id: fixture.item,
      response: { text: "Mina collects blue shells." },
      is_correct: false,
      score: 0.75,
    });
    if (answer.error) throw answer.error;

    const review = await db.from("attempt_item_reviews").insert({
      attempt_id: fixture.latestAttempt,
      exercise_item_id: fixture.item,
      feedback: {
        mode: "dictation",
        context: {
          position: 1,
          prompt: "Listen for the sentence.",
          sourceSentence: null,
          segment: { assetId: fixture.asset, startMs: 1000, endMs: 2000 },
        },
        transcript: "Mina collects blue stones.",
        diff: [
          { type: "correct", expected: "Mina" },
          { type: "correct", expected: "collects" },
          { type: "correct", expected: "blue" },
          { type: "substituted", expected: "stones.", response: "shells." },
        ],
        explanation: "The recording says stones, not shells.",
      },
    });
    if (review.error) throw review.error;

    const completion = await db.from("exercise_completions").insert({
      user_id: fixture.user,
      exercise_id: fixture.exercise,
      course_id: fixture.course,
      exercise_version: fixture.exerciseVersion,
      first_attempt_id: fixture.firstAttempt,
      latest_attempt_id: fixture.latestAttempt,
      completed_at: new Date(Date.now() - 40_000).toISOString(),
    });
    if (completion.error) throw completion.error;
  });

  test.afterAll(async () => {
    const db = admin();
    if (fixture.user) {
      const attempts = await db.from("attempts").delete().eq("user_id", fixture.user);
      if (attempts.error) throw attempts.error;
    }
    if (fixture.exercise) {
      const exercise = await db.from("exercises").delete().eq("id", fixture.exercise);
      if (exercise.error) throw exercise.error;
    }
    if (fixture.segment) {
      const segment = await db.from("media_segments").delete().eq("id", fixture.segment);
      if (segment.error) throw segment.error;
    }
    if (fixture.asset) {
      const asset = await db.from("media_assets").delete().eq("id", fixture.asset);
      if (asset.error) throw asset.error;
    }
    if (fixture.course) {
      const course = await db.from("courses").delete().eq("id", fixture.course);
      if (course.error) throw course.error;
    }
    if (fixture.skill) {
      const skill = await db.from("skills").delete().eq("id", fixture.skill);
      if (skill.error) throw skill.error;
    }
    if (fixture.user) {
      const user = await db.auth.admin.deleteUser(fixture.user);
      if (user.error) throw user.error;
    }
  });

  test("opens the latest result with answer context and announces delayed navigation", async ({ page }) => {
    await login(page);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    // Install the gate before rendering the shortcut so a production prefetch cannot make the
    // click instant and hide the pending announcement this regression test is meant to observe.
    await page.route(`**/history/${fixture.latestAttempt}*`, (route) => gate.then(() => route.continue()));
    await page.goto(`/learn/courses/${fixture.slug}/${fixture.skillCode}`);

    const exercise = page.locator("article", { hasText: "E2E saved result practice" });
    const resultLink = exercise.getByRole("link", { name: "View latest result", exact: true });
    await expect(resultLink).toHaveAttribute("href", `/history/${fixture.latestAttempt}`);
    await expect(exercise.getByRole("link", { name: "Practice again", exact: true })).toBeVisible();

    await resultLink.evaluate((node) => (node as HTMLAnchorElement).click());
    await expect(page.getByRole("status", { name: "Opening page…", exact: true })).toBeVisible();
    release();

    await expect(page).toHaveURL(new RegExp(`/history/${fixture.latestAttempt}$`));
    await expect(page.getByRole("heading", { name: "E2E saved result practice", exact: true })).toBeVisible();
    await expect(page.getByText("Listen for the sentence.", { exact: true })).toBeVisible();
    await expect(page.getByText(/Mina collects blue shells\./)).toBeVisible();
    await expect(page.getByText(/Mina collects blue stones\./)).toBeVisible();
    await expect(page.getByText("The recording says stones, not shells.", { exact: true })).toBeVisible();
  });

  test("lets the learner retry saved review audio after a failed renewal", async ({ page }) => {
    const wavBytes = createSilentWavBuffer(3);
    let renewalCalls = 0;

    await page.route(`**/history/${fixture.latestAttempt}*`, async (route) => {
      if (route.request().method() === "POST" && route.request().headers()["next-action"]) {
        renewalCalls += 1;
        if (renewalCalls === 1) {
          await route.abort("failed");
          return;
        }
        // Ensure presigned timestamp advances by at least 1s so the renewed URL is distinct.
        await new Promise((resolve) => setTimeout(resolve, 1100));
        await route.continue();
        return;
      }
      await route.continue();
    });

    await page.route(
      (url) => url.pathname.endsWith(".wav") && url.searchParams.has("X-Amz-Signature"),
      async (route) => {
        if (renewalCalls < 2) {
          await route.fulfill({ status: 403, body: "Expired" });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: "audio/wav",
          headers: { "access-control-allow-origin": "*", "accept-ranges": "bytes" },
          body: wavBytes,
        });
      },
    );

    await login(page);
    await page.goto(`/history/${fixture.latestAttempt}`);

    const audio = page.getByLabel("Segment recording", { exact: true });
    await expect(audio).toBeVisible();
    const initialSrc = await audio.getAttribute("src");
    expect(initialSrc).toContain("#t=1,2");

    await audio.evaluate((node) => {
      void (node as HTMLAudioElement).play().catch(() => {});
    });

    const alert = page.getByRole("alert").filter({ hasText: "Couldn’t load this recording." });
    await expect(alert).toBeVisible({ timeout: 30_000 });
    await expect(audio).toBeVisible();
    await expect.poll(() => renewalCalls).toBe(1);

    const retryButton = alert.getByRole("button", { name: "Retry", exact: true });
    await audio.evaluate((node) => {
      const el = node as HTMLAudioElement & { __resumedPlaying?: boolean };
      el.__resumedPlaying = false;
      el.addEventListener("playing", () => {
        el.__resumedPlaying = true;
      });
    });
    await retryButton.click();

    await expect(alert).toBeHidden({ timeout: 30_000 });
    await expect.poll(() => renewalCalls).toBe(2);
    const renewedSrc = await audio.getAttribute("src");
    expect(renewedSrc).toContain("#t=1,2");
    expect(renewedSrc).not.toBe(initialSrc);
    await expect
      .poll(
        () =>
          audio.evaluate((node) => {
            const el = node as HTMLAudioElement & { __resumedPlaying?: boolean };
            return Boolean(el.__resumedPlaying) || (!el.paused && el.currentTime > 1);
          }),
        { timeout: 30_000 },
      )
      .toBe(true);
  });

  test("lets the learner retry saved review audio when the initial URL is missing", async ({ page }) => {
    const db = admin();
    const wavBytes = createSilentWavBuffer(3);

    await page.route(
      (url) => url.pathname.endsWith(".wav") && url.searchParams.has("X-Amz-Signature"),
      async (route) => {
        await route.fulfill({
          status: 200,
          contentType: "audio/wav",
          headers: { "access-control-allow-origin": "*", "accept-ranges": "bytes" },
          body: wavBytes,
        });
      },
    );

    const pendingUpdate = await db.from("media_assets").update({ upload_state: "pending" }).eq("id", fixture.asset);
    if (pendingUpdate.error) throw pendingUpdate.error;

    try {
      await login(page);
      await page.goto(`/history/${fixture.latestAttempt}`);

      const audio = page.getByLabel("Segment recording", { exact: true });
      await expect(audio).toBeVisible();
      expect(await audio.getAttribute("src")).toBeNull();

      const alert = page.getByRole("alert").filter({ hasText: "Couldn’t load this recording." });
      await expect(alert).toBeVisible();

      const readyUpdate = await db.from("media_assets").update({ upload_state: "ready" }).eq("id", fixture.asset);
      if (readyUpdate.error) throw readyUpdate.error;

      await alert.getByRole("button", { name: "Retry", exact: true }).click();

      await expect(alert).toBeHidden({ timeout: 30_000 });
      await expect(audio).toHaveAttribute("src", /#t=1,2$/);
      await expect
        .poll(() => audio.evaluate((node) => (node as HTMLAudioElement).readyState), { timeout: 30_000 })
        .toBeGreaterThanOrEqual(2);
    } finally {
      await db.from("media_assets").update({ upload_state: "ready" }).eq("id", fixture.asset);
    }
  });

  test("keeps mobile navigation feedback visible during query-only navigation", async ({ page }) => {
    const db = admin();
    const extraAttempts = await db
      .from("attempts")
      .insert(
        Array.from({ length: 29 }, (_, idx) => ({
          user_id: fixture.user,
          exercise_id: fixture.exercise,
          course_id: fixture.course,
          exercise_version: fixture.exerciseVersion,
          started_at: new Date(Date.now() - (idx + 200) * 1000).toISOString(),
          submitted_at: new Date(Date.now() - (idx + 199) * 1000).toISOString(),
          score: 1,
          max_score: 1,
          is_completed: true,
          review_unlocked: true,
        })),
      )
      .select("id");
    if (extraAttempts.error) throw extraAttempts.error;

    try {
      await page.setViewportSize({ width: 390, height: 844 });
      await login(page);
      await page.goto("/history?page=2");
      await expect(page).toHaveURL(/\/history\?page=2$/);

      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route(
        (url) => url.pathname === "/history" && !url.searchParams.has("page"),
        (route) => gate.then(() => route.continue()),
      );

      const nav = page.getByRole("navigation", { name: "Main navigation" });
      await nav.getByRole("button", { name: "Navigation menu", exact: true }).click();
      await expect(nav).toHaveAttribute("data-open", "true");

      const historyLink = nav.locator('a[href="/history"]');
      await historyLink.click();

      try {
        await expect(nav).toHaveAttribute("data-open", "true");
        await expect(historyLink.locator('[data-navigation-pending="true"]')).toBeVisible();
        await expect(nav.getByRole("status", { name: "Opening page…", exact: true })).toBeVisible();
      } finally {
        release();
      }

      await expect(page).toHaveURL(/\/history$/);
      await expect(nav).toHaveAttribute("data-open", "false");
    } finally {
      await db
        .from("attempts")
        .delete()
        .in(
          "id",
          extraAttempts.data.map((row) => row.id),
        );
    }
  });
});

import { randomUUID } from "node:crypto";
import { expect, test, type Page, type Request } from "@playwright/test";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSharedRecording, lessonTitle, required, sentences, signIn } from "./shared-listening-fixture";

// Reuse the action and arguments, but authenticate with the target browser's own cookies.
async function replayAction(page: Page, request: Request) {
  const headers = request.headers();
  const response = await page.request.post(request.url(), {
    headers: { "next-action": headers["next-action"], "content-type": headers["content-type"] },
    data: request.postDataBuffer()!,
  });
  return response.text();
}

test("shared Listening recording: practice recovery, missed lines, access and assignment grading", async ({ page, browser, baseURL }) => {
  test.skip(process.env.E2E_DICTATION !== "1" || process.env.E2E_AUTH !== "1",
    "Requires an isolated project, digital Listening and both E2E_DICTATION=1 and E2E_AUTH=1");
  test.setTimeout(240_000);
  const cleanup: (() => Promise<void>)[] = [];
  try {
    const fixture = await createSharedRecording(page, cleanup);
    const { db, student, lessonId, paperId, sharedAssetId } = fixture;
    const paperUrl = `/learn/exercises/${paperId}`;
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const answer = page.getByRole("textbox", { name: "Your answer" });
    const audio = page.locator("audio");
    const summary = page.getByRole("region", { name: "Practice summary" });
    let paperAttemptId = "";
    const paperState = async () => ({
      attempts: required(await db.from("attempts").select("*").eq("user_id", student.id).eq("exercise_id", paperId)),
      checkpoint: required(await db.from("listening_attempt_checkpoints").select("*")
        .eq("user_id", student.id).eq("exercise_id", paperId).single()),
      answers: required(await db.from("attempt_answers").select("*").eq("attempt_id", paperAttemptId)),
    });
    await test.step("Save a paper answer and checkpoint on the shared asset", async () => {
      // Keep checkpoint requests running through navigation so their writes can settle before the baseline read.
      await page.route(url => url.pathname === paperUrl, async route => {
        if (!route.request().postData()?.includes('"expectedCheckpointRevision"')) return route.fallback();
        const response = await route.fetch();
        await route.fulfill({ response });
      });
      await page.goto(paperUrl);
      await button("Play").click();
      await expect(page.getByTestId("listening-status-label")).toContainText("Audio is Playing");
      const readCheckpoint = () => db.from("listening_attempt_checkpoints").select("attempt_id,media_asset_id,phase")
        .eq("user_id", student.id).eq("exercise_id", paperId).maybeSingle().throwOnError();
      await expect.poll(async () => (await readCheckpoint()).data?.phase, { timeout: 15_000 }).toBe("playing");
      const checkpoint = required(await readCheckpoint());
      expect(checkpoint.media_asset_id).toBe(sharedAssetId);
      paperAttemptId = checkpoint.attempt_id;
      await page.getByRole("button", { name: /Part 3/ }).click();
      await page.getByTestId("gap-input-14").fill("Market");
      await expect.poll(async () => {
        const { checkpoint, answers } = await paperState();
        return checkpoint.offset_ms > 0 && answers.length === 1;
      }, { timeout: 15_000 }).toBe(true);
      await page.goto(fixture.catalog);
      await page.unrouteAll({ behavior: "wait" });
    });
    const beforePractice = await paperState();
    expect(beforePractice.attempts).toHaveLength(1);
    const row = page.getByRole("article").filter({ has: page.getByRole("heading", { name: lessonTitle, exact: true }) });
    const opening = page.waitForResponse(response => !!response.request().postData()?.includes("startWithoutPreview"));
    await row.getByRole("link", { name: "Start without preview" }).click();
    await expect(answer).toBeVisible();
    const workspace = await (await opening).text();
    for (const sentence of sentences) expect(workspace).not.toContain(sentence);
    expect(workspace).not.toContain(fixture.audioKey);
    await expect(button("Show sentence")).toHaveCount(0);
    await button("Check").click();
    await expect(page.getByRole("tabpanel", { name: "Dictation" }).getByRole("alert")).toContainText("Enter the words you heard");
    const session = required(await db.from("dictation_practice_sessions").select("id,transcript_opened_at")
      .eq("user_id", student.id).single());
    expect(session.transcript_opened_at).toBeNull();
    const sessionItems = async () => required(await db.from("dictation_practice_items").select("position,check_count,draft")
      .eq("session_id", session.id).order("position"));
    const originalResult = async () => required(await db.from("dictation_practice_results").select("*")
      .eq("user_id", student.id).single());
    const action = (key: string) => page.waitForRequest(req =>
      !!req.headers()["next-action"] && !!req.postData()?.includes(key));
    const check = async (text: string) => {
      await answer.fill(text);
      await answer.press("Enter");
      // A replay receipt, draft flush and check may queue three live server calls.
      await expect(page.getByText(/Sentence matched/)).toBeVisible({ timeout: 15_000 });
    };
    const play = async (start: number) => {
      await expect(button("Play sentence").or(button("Replay sentence"))).toBeEnabled();
      // The player rewinds immediately on pause. Observe the media clock before that seek.
      await audio.evaluate((element: HTMLAudioElement) => {
        const pause = element.pause.bind(element);
        element.pause = () => {
          if (!element.paused) element.dataset.stoppedAt = String(element.currentTime);
          pause();
        };
      });
      await answer.press("Alt+r");
      await expect.poll(() => audio.evaluate((a: HTMLAudioElement, offset) =>
        !a.paused && a.currentTime >= offset && a.currentTime < offset + 1.5, start)).toBe(true);
      await expect.poll(() => audio.evaluate((a: HTMLAudioElement, offset) =>
        a.paused && a.currentTime === offset, start)).toBe(true);
      const stoppedAt = await audio.evaluate(element => Number(element.dataset.stoppedAt));
      expect(stoppedAt).toBeGreaterThanOrEqual(start + 1.5);
      expect(stoppedAt).toBeLessThanOrEqual(start + 1.6);
    };
    let lostCheck = true;
    let lostFinish = true;
    await page.route(`**/learn/exercises/${lessonId}*`, async route => {
      const body = route.request().postData() ?? "";
      const checking = body.includes("requestId") && lostCheck;
      const finishing = body.includes("confirmUnresolved") && lostFinish;
      if (!checking && !finishing) return route.continue();
      // Commit the request on the server and lose only the response.
      const response = await route.fetch();
      expect(await response.text()).toContain('"ok":true');
      if (checking) lostCheck = false;
      if (finishing) lostFinish = false;
      await route.abort("failed");
    });
    const playback = action(sharedAssetId);
    const firstCheck = action("requestId");
    await test.step("Retry a committed check, resume the second draft and replay the selected clip", async () => {
      await play(3);
      await answer.fill(sentences[0]);
      await answer.press("Enter");
      await expect(page.getByRole("tabpanel", { name: "Dictation" }).getByRole("alert")).toContainText("Check again to retry");
      await button("Check").click();
      await expect(page.getByText(/Sentence matched/)).toBeVisible();
      expect((await sessionItems())[0].check_count).toBe(1);
      await button("Next sentence").click();
      const oldSave = action('"draft"');
      await answer.fill("Theo");
      await expect(page.getByText("Progress saved")).toBeVisible();
      const staleDraft = await oldSave;
      await answer.fill("Theo carried");
      await expect(page.getByText("Progress saved")).toBeVisible();
      expect(await replayAction(page, staleDraft)).toContain("conflict");
      await page.reload();
      await expect(page.getByRole("heading", { name: "Sentence 2 of 4" })).toBeVisible();
      await expect(answer).toHaveValue("Theo carried");
      await expect(button("Show sentence")).toHaveCount(0);
      const checked = page.waitForResponse(response => !!response.request().postData()?.includes("requestId"));
      await answer.press("Enter");
      await expect(page.getByText(/Listen again to the ending/)).toBeVisible();
      expect(await (await checked).text()).not.toMatch(/umbrellas/i);
      await answer.fill("Theo carried blue umbrellas today");
      await answer.press("Enter");
      await expect(page.getByText(/extra word/)).toBeVisible();
      await expect(button("Next sentence")).toHaveCount(0);
      await answer.fill("Wrong");
      await answer.press("Enter");
      await expect(page.getByText(/Listen again to the whole sentence/)).toBeVisible();
      // Cancel the first URL request for this fresh player, then let its response arrive.
      const release = Promise.withResolvers<void>();
      let interceptRenewal = true;
      await page.route(`**/learn/exercises/${lessonId}*`, async route => {
        if (!interceptRenewal || !route.request().postData()?.includes(sharedAssetId)) return route.fallback();
        interceptRenewal = false;
        await release.promise;
        await route.continue();
      });
      const renewal = action(sharedAssetId);
      const reply = page.waitForResponse(response => !!response.request().postData()?.includes(sharedAssetId));
      try {
        await answer.press("Alt+r");
        await renewal;
        await button("Stop").click();
      } finally {
        release.resolve();
      }
      await (await reply).finished();
      await expect(audio).toHaveJSProperty("src", "");
      await expect(audio).toHaveJSProperty("paused", true);
      await play(6);
      await check(sentences[1]);
      await button("Next sentence").click();
      await expect(page.getByRole("heading", { name: "Sentence 3 of 4" })).toBeVisible();
    });
    const other = await browser.newPage({ baseURL });
    cleanup.push(() => other.close());
    const transcript = page.waitForResponse(response => {
      const request = response.request();
      return !!request.headers()["next-action"] && request.postData() === JSON.stringify([{ sessionId: session.id }]);
    }).then(async response => {
      expect(await response.text()).toContain(sentences[0]);
      return response.request();
    });
    await test.step("Open the transcript after checking and enforce session ownership", async () => {
      await page.getByRole("tab", { name: "Full transcript" }).click();
      await expect(button("Play all")).toBeVisible();
      const transcriptRequest = await transcript;
      await page.getByRole("tab", { name: "Dictation", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Sentence 3 of 4" })).toBeVisible();

      for (const request of [await playback, transcriptRequest, await firstCheck]) {
        const denied = await replayAction(other, request);
        expect(denied).not.toContain(fixture.audioKey);
        expect(denied).not.toContain(sentences[1]);
        expect(denied).not.toContain('"ok":true');
      }
      await signIn(other, fixture.other.email);
      expect(await replayAction(other, await playback)).not.toContain(fixture.audioKey);
      expect(await replayAction(other, transcriptRequest)).toContain("This practice session is unavailable");
      await db.from("enrollments").insert({ course_id: fixture.courseId, user_id: fixture.other.id, status: "active" }).throwOnError();
      expect(await replayAction(other, transcriptRequest)).toContain("This practice session is unavailable");
      expect(await replayAction(other, await firstCheck)).toContain("This practice session is unavailable");
    });
    await test.step("Reveal, skip, revisit and retry a committed finish", async () => {
      await answer.fill("We crossed");
      await button("Skip for now").click();
      await button("Back").click();
      await expect(answer).toHaveValue("We crossed");
      await button("I couldn't catch any words").click();
      await button("Show sentence").click();
      await expect(page.getByText(sentences[2], { exact: true })).toBeVisible();
      await check(sentences[2]);
      await button("Next sentence").click();
      await expect(page.getByRole("heading", { name: "Sentence 4 of 4" })).toBeVisible();
      await play(12);
      await button("Finish").click();
      await expect(button("Return to sentence 4")).toBeVisible();
      await button("Finish practice").click();
      await expect(page.getByRole("tabpanel", { name: "Dictation" }).getByRole("alert")).toContainText("Could not finish practice");
      await button("Finish practice").click();
      await expect(summary).toContainText("25% (1 of 4 sentences)");
      await expect(summary).toContainText("Transcript opened after the first check");
      for (const label of ["First-check matches", "Later corrections", "Revealed", "Unresolved"]) {
        await expect(summary.locator("dt").filter({ hasText: label }).locator("..").locator("dd").first()).toHaveText("1");
      }
      await expect(summary).toContainText("1 after replay");
      expect((await sessionItems()).map(item => item.check_count)).toEqual([1, 4, 2, 0]);
    });
    const original = await originalResult();
    await test.step("Complete exactly the three missed sentences and preserve the first result", async () => {
      const foreignHistory = await other.request.get(`/history/${original.id}`);
      const history = await foreignHistory.text();
      expect(history).not.toContain(sentences[0]);
      expect(history).not.toContain("First-check sentence accuracy");
      await page.getByRole("link", { name: "Practise these again" }).click();
      await expect(page.getByRole("heading", { name: "Sentence 1 of 3" })).toBeVisible();
      for (const [index, sentence] of sentences.slice(1).entries()) {
        await expect(page.getByRole("heading", { name: `Sentence ${index + 1} of 3` })).toBeVisible();
        await play((index + 2) * 3);
        await check(sentence);
        if (index < 2) await button("Next sentence").click();
      }
      await button("Finish").click();
      await expect(summary).toContainText("Review complete");
      await expect(summary).toContainText("100% (3 of 3 sentences)");
      expect(await originalResult()).toEqual(original);
      const attempts = required(await db.from("attempts").select("id").eq("user_id", student.id).eq("exercise_id", lessonId));
      expect(attempts).toEqual([{ id: original.id }]);
      expect(await paperState()).toEqual(beforePractice);
    });
    await test.step("Grade the same exercise as a classroom assignment", async () => {
      const group = required(await db.from("classroom_groups").insert({
        course_id: fixture.courseId, teacher_id: fixture.teacher.id, name: "Shared recording",
      }).select("id").single());
      cleanup.push(async () => {
        await db.from("attempts").delete().eq("user_id", student.id).throwOnError();
        await db.from("classroom_assignments").delete().eq("group_id", group.id).throwOnError();
        await db.from("classroom_groups").delete().eq("id", group.id).throwOnError();
      });
      await db.from("classroom_members").insert({ group_id: group.id, student_id: student.id }).throwOnError();
      const assignment = required(await db.from("classroom_assignments").insert({
        group_id: group.id, exercise_id: lessonId,
      }).select("id").single());
      const response = await page.goto(`/assignments/${assignment.id}`);
      const html = await response!.text();
      for (const sentence of sentences) expect(html).not.toContain(sentence);
      await expect(page.getByRole("tab", { name: "Full transcript" })).toHaveCount(0);
      for (const [i, sentence] of sentences.entries()) {
        await page.getByLabel(`Your answer for item ${i + 1}`).fill(sentence.split(" ").slice(0, 3).join(" "));
      }
      await button("Submit answers").click();
      await expect(page.getByRole("status")).toContainText("Overall score: 75%");
      const submitted = required(await db.from("attempts").select("score,max_score,review_unlocked")
        .eq("assignment_id", assignment.id).eq("user_id", student.id).single());
      expect(submitted).toEqual({ score: 0.75, max_score: 1, review_unlocked: true });
      const teacher = await browser.newPage({ baseURL });
      cleanup.push(() => teacher.close());
      await signIn(teacher, fixture.teacher.email);
      await teacher.goto(`/teacher/assignments/${assignment.id}`);
      await expect(teacher.locator("tbody")).toContainText("75%");
      expect(await paperState()).toEqual(beforePractice);
    });
    await test.step("Pause study, resume the paper and revoke enrollment", async () => {
      await fixture.publishStudy(false);
      expect(await replayAction(page, await transcript)).toContain("This practice session is unavailable");
      await page.goto(fixture.catalog);
      await expect(row.getByRole("link", { name: "Start without preview" })).toHaveCount(0);
      await page.goto(paperUrl);
      const resume = button("Continue here").or(button("Continue listening"));
      const playing = page.getByTestId("listening-status-label").filter({ hasText: "Audio is Playing" });
      await expect(resume.or(playing).first()).toBeVisible();
      if (await button("Continue here").isVisible()) await button("Continue here").click();
      await expect(button("Continue listening").or(playing).first()).toBeVisible();
      if (await button("Continue listening").isVisible()) await button("Continue listening").click();
      await expect(playing).toBeVisible();
      await expect(page.getByTestId("gap-input-14")).toHaveValue("Market");
      await page.goto("/history");
      await db.from("enrollments").delete().eq("user_id", student.id).eq("course_id", fixture.courseId).throwOnError();
      expect(await replayAction(page, await playback)).not.toContain(fixture.audioKey);
      const denied = await page.request.get(`/learn/exercises/${lessonId}`);
      expect(await denied.text()).not.toContain(fixture.audioKey);
      await page.goto(`/history/${original.id}`);
      await expect(summary).toContainText("25% (1 of 4 sentences)");
    });
  } finally {
    const errors: unknown[] = [];
    for (const remove of cleanup.reverse()) {
      try {
        await remove();
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length) {
      const codes = errors.map(error => error && typeof error === "object" && "code" in error
        ? String(error.code) : error instanceof Error ? error.name : "unknown");
      throw new AggregateError(errors, `Failed to remove shared recording fixtures (${codes.join(", ")})`);
    }
  }
});

async function withPracticeStudent(page: Page, run: (
  sample: { id: string; title: string }, userId: string, signInStudent: (page: Page) => Promise<void>,
) => Promise<void>) {
  const db = getSupabaseAdminClient();
  const prefix = process.env.E2E_EMAIL_PREFIX ?? "e2e-";
  if (prefix.length < 4 || !/[-_.+]$/.test(prefix)) throw new Error("Unsafe E2E_EMAIL_PREFIX");
  const email = `${prefix}practice-${randomUUID()}@example.com`;
  const password = `Practice-${randomUUID()}`;
  const course = await db.from("courses").select("id").eq("slug", "b1-preliminary").single();
  if (course.error) throw course.error;
  const sample = await db.from("exercises").select("id,title").eq("course_id", course.data.id)
    .eq("exercise_type", "dictation").eq("slug", "listening-dictation-001").single();
  if (sample.error) throw sample.error;
  const signInStudent = async (target: Page) => {
    await target.goto("/login");
    await target.getByLabel("Email").fill(email);
    await target.getByLabel("Password").fill(password);
    await target.getByRole("button", { name: "Sign in" }).click();
    await expect(target).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
  };
  const user = await db.auth.admin.createUser({ email, password, email_confirm: true });
  if (user.error) throw user.error;
  try {
    const enrollment = await db.from("enrollments").insert({ course_id: course.data.id, user_id: user.data.user.id, status: "active" });
    if (enrollment.error) throw enrollment.error;
    await signInStudent(page);
    await run(sample.data, user.data.user.id, signInStudent);
  } finally {
    const deleted = await db.auth.admin.deleteUser(user.data.user.id);
    if (deleted.error) throw deleted.error;
  }
}

test.describe("Sentence dictation practice", () => {
  test.skip(process.env.E2E_DICTATION !== "1", "Requires the published B1 study pilot and audio");

  test("save and exit stops audio and resumes the same sentence after a new login", async ({ page, browser }) => {
    test.setTimeout(120_000);
    await withPracticeStudent(page, async (sample, userId, signInStudent) => {
      const db = getSupabaseAdminClient();
      const catalog = "/learn/courses/b1-preliminary/LISTENING";
      const answer = page.getByRole("textbox", { name: "Your answer" });
      const exit = page.getByRole("button", { name: "Save and exit" });
      const resume = (target: Page) => target.getByRole("article").filter({ hasText: sample.title })
        .getByRole("link", { name: "Resume dictation" });
      const { media_segments: segment } = required(await db.from("exercise_items")
        .select("media_segments(start_ms,end_ms)").eq("exercise_id", sample.id).eq("position", 2).single());
      if (!segment) throw new Error("Missing recording segment for sentence 2");
      await page.setViewportSize({ width: 360, height: 800 });
      await page.goto(`/learn/exercises/${sample.id}?mode=dictation`);
      await page.getByRole("button", { name: "Skip for now" }).click();
      await expect(page.getByRole("heading", { name: /^Sentence 2 of/ })).toBeVisible();

      const draft = "Still working on this";
      let offline = true;
      await page.route(`**/learn/exercises/${sample.id}*`, route => {
        if (offline && route.request().postData()?.includes(draft)) return route.abort();
        return route.continue();
      });
      await answer.fill(draft);
      await exit.click();
      await expect(page.getByText("Could not save your answer. Your text is still here.")).toBeVisible();
      await expect(answer).toHaveValue(draft);
      offline = false;
      await answer.fill(draft + " sentence");
      const navigation = Promise.withResolvers<void>();
      const releaseNavigation = Promise.withResolvers<void>();
      await page.route(url => url.pathname === catalog, async route => {
        navigation.resolve();
        await releaseNavigation.promise;
        await route.continue();
      });
      const audio = page.locator("audio");
      // Capture the media clock before the player can rewind at the natural endpoint.
      await audio.evaluate((element: HTMLAudioElement) => {
        const pause = element.pause.bind(element);
        element.pause = () => {
          if (!element.paused) element.dataset.exitPauseMs = String(element.currentTime * 1000);
          pause();
        };
      });
      await page.getByLabel("Speed").selectOption("0.75");
      await page.getByRole("button", { name: "Play sentence" }).click();
      await expect.poll(() => audio.evaluate((element: HTMLAudioElement) => element.paused)).toBe(false);
      try {
        await exit.click();
        await navigation.promise;
        await expect.poll(() => audio.evaluate((element: HTMLAudioElement) => element.paused)).toBe(true);
        const pausedAtMs = await audio.evaluate(element => Number(element.dataset.exitPauseMs));
        expect(pausedAtMs).toBeGreaterThanOrEqual(segment.start_ms);
        expect(pausedAtMs).toBeLessThan(segment.end_ms);
        const transcript = page.getByRole("tab", { name: "Full transcript" });
        await expect(transcript).toHaveAttribute("disabled", "");
      } finally {
        releaseNavigation.resolve();
      }
      await expect(page).toHaveURL(new RegExp(`${catalog}#exercise-${sample.id}$`));
      await expect(resume(page)).toBeVisible();
      const sessions = required(await db.from("dictation_practice_sessions").select("id,finished_at,result_id,active_tab")
        .eq("user_id", userId).eq("exercise_id", sample.id));
      expect(sessions).toEqual([{ id: expect.any(String), finished_at: null, result_id: null, active_tab: "dictation" }]);
      expect(required(await db.from("attempts").select("id").eq("user_id", userId))).toEqual([]);
      const context = await browser.newContext();
      try {
        const freshPage = await context.newPage();
        await signInStudent(freshPage);
        await freshPage.goto(catalog);
        await resume(freshPage).click();
        await expect(freshPage.getByRole("heading", { name: /^Sentence 2 of/ })).toBeVisible();
        await expect(freshPage.getByRole("textbox", { name: "Your answer" })).toHaveValue(draft + " sentence");
      } finally {
        await context.close();
      }
    });
  });

  test("preview, correct after replay, reveal, review and start without preview", async ({ page }) => {
    test.setTimeout(180_000);
    await withPracticeStudent(page, async (sample, userId) => {
      const catalog = "/learn/courses/b1-preliminary/LISTENING";
      await page.goto(catalog);
      const row = page.getByRole("article").filter({ has: page.getByRole("heading", { name: sample.title, exact: true }) });
      await row.getByRole("link", { name: "Start practice" }).click();
      const button = (name: string) => page.getByRole("button", { name, exact: true });
      const answer = page.getByRole("textbox", { name: "Your answer" });
      await expect(page.getByRole("tab", { name: "Full transcript" })).toHaveAttribute("aria-selected", "true");
      await expect(button("Play all")).toBeVisible();
      await button("Play all").click();
      await expect(page.getByText("Playing", { exact: true })).toBeVisible({ timeout: 30_000 });
      await expect(page.getByRole("button", { name: /Play sentence 2/ })).toContainText("Playing", { timeout: 15_000 });
      await page.getByRole("button", { name: /Play sentence 1/ }).click();
      await expect(page.getByRole("button", { name: /Play sentence 1/ })).toContainText("Playing");
      await button("Start dictation").click();
      await page.setViewportSize({ width: 360, height: 800 });
      await answer.fill("Jasper collects purple shell");
      await page.getByRole("tab", { name: "Full transcript" }).click();
      await expect(button("Play all")).toBeVisible();
      await page.getByRole("tab", { name: "Dictation", exact: true }).click();
      await expect(answer).toHaveValue("Jasper collects purple shell");
      await page.reload();
      await expect(answer).toHaveValue("Jasper collects purple shell");
      await answer.press("Enter");
      await expect(page.getByText(/Listen again to the ending/)).toBeVisible();
      await expect(page.getByText("Jasper collects purple shells.", { exact: true })).toHaveCount(0);
      await page.getByLabel("Speed").selectOption("0.75");
      await answer.press("Alt+r");
      await expect.poll(() => page.locator("audio").evaluate((a: HTMLAudioElement) => !a.paused && a.playbackRate === 0.75)).toBe(true);
      await answer.fill("Jasper collects purple shells");
      await answer.press("Enter");
      await button("Next sentence").click();
      await button("I couldn't catch any words").click();
      await button("Show sentence").click();
      await expect(page.getByText("Mabel paints quiet villages.", { exact: true })).toBeVisible();
      await button("Next sentence").click();
      await button("Finish").click();
      await expect(button("Return to sentence 3")).toBeVisible();
      await button("Finish practice").click();
      await expect(page.getByText("1 after replay")).toBeVisible();
      await expect(page.getByText("Transcript opened before the first check")).toBeVisible();
      await page.getByRole("link", { name: "View saved result" }).click();
      await expect(page.getByText("Jasper collects purple shell", { exact: true })).toBeVisible();
      await expect(page.getByText("Jasper collects purple shells", { exact: true })).toBeVisible();
      await page.getByRole("link", { name: "Practise these again" }).click();
      await expect(page.getByText("Missed-sentence review")).toBeVisible();
      await expect(answer).toHaveValue("");
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.goto(catalog);
      await row.getByRole("link", { name: "Start without preview" }).click();
      await expect(answer).toBeVisible();
      await expect(page.getByText("Jasper collects purple shells.", { exact: true })).toHaveCount(0);
      await answer.fill("Jasper collects purple shell");
      await expect(page.getByText("Progress saved")).toBeVisible();
      let checkedPayload: string | undefined;
      await page.route("**/learn/exercises/**", async route => {
        if (!route.request().headers()["next-action"] || !route.request().postData()?.includes("requestId")) {
          await route.continue();
          return;
        }
        const response = await route.fetch();
        checkedPayload = await response.text();
        await route.fulfill({ response });
      });
      await answer.press("Enter");
      await expect(page.getByText(/Listen again to the ending/)).toBeVisible();
      expect(checkedPayload).toContain("Listen again to the ending");
      expect(checkedPayload).not.toMatch(/\bshells\b/i);
      const open = await getSupabaseAdminClient().from("dictation_practice_sessions").select("transcript_opened_at").eq("user_id", userId)
        .is("finished_at", null).is("review_result_id", null).single();
      expect(open.error).toBeNull();
      expect(open.data?.transcript_opened_at).toBeNull();
      await page.getByRole("tab", { name: "Full transcript" }).click();
      await expect(button("Play all")).toBeVisible();
      await page.reload();
      await expect(button("Play all")).toBeVisible();
      await page.goto(catalog);
      await row.getByRole("link", { name: "Start without preview" }).click();
      await expect(answer).toHaveValue("Jasper collects purple shell");
      await expect(page.getByRole("tab", { name: "Dictation", exact: true })).toHaveAttribute("aria-selected", "true");
    });
  });

  test("keeps a failed draft and cancels pending audio renewal on tab change", async ({ page }) => {
    test.setTimeout(120_000);
    await withPracticeStudent(page, async (sample) => {
      await page.setViewportSize({ width: 360, height: 800 });
      await page.goto(`/learn/exercises/${sample.id}?mode=dictation`);
      const button = (name: string) => page.getByRole("button", { name, exact: true });
      const answer = page.getByRole("textbox", { name: "Your answer" });
      const audio = page.locator("audio");
      const transcript = page.getByRole("tab", { name: "Full transcript" });
      const dictation = page.getByRole("tab", { name: "Dictation", exact: true });
      const draft = "Jasper collects";
      await expect(answer).toBeVisible();

      let failDraft = true;
      let failAudio = false;
      let holdAudio = false;
      const renewalStarted = Promise.withResolvers<void>();
      const releaseRenewal = Promise.withResolvers<void>();
      await page.route(`**/learn/exercises/${sample.id}*`, async (route) => {
        const request = route.request();
        const isAction = request.method() === "POST" && request.headers()["next-action"];
        if (isAction && failDraft && request.postData()?.includes(draft)) {
          failDraft = false;
          await route.abort();
          return;
        }
        if (isAction && failAudio) {
          failAudio = false;
          await route.abort();
          return;
        }
        if (isAction && holdAudio) {
          holdAudio = false;
          renewalStarted.resolve();
          await releaseRenewal.promise;
        }
        await route.continue();
      });

      await answer.fill(draft);
      await expect(page.getByText("Could not save your answer. Your text is still here.")).toBeVisible();
      await expect(answer).toHaveValue(draft);
      await button("Retry save").click();
      await expect(page.getByText("Progress saved")).toBeVisible();
      await page.reload();
      await expect(answer).toHaveValue(draft);

      failAudio = true;
      await answer.press("Alt+r");
      await expect(page.getByText("Could not play the recording. Please try again.")).toBeVisible();
      await expect(answer).toBeFocused();
      await button("Retry audio").click();
      await expect.poll(() => audio.evaluate((element: HTMLAudioElement) => !element.paused)).toBe(true);
      await button("Stop").click();

      // Revisiting Dictation mounts a fresh player that needs a signed URL.
      await transcript.click();
      await expect(button("Play all")).toBeVisible();
      await dictation.click();
      await expect(answer).toHaveValue(draft);
      const abandoned = await audio.elementHandle();
      await abandoned.evaluate((element: HTMLAudioElement) => {
        const play = element.play.bind(element);
        element.dataset.playCalls = "0";
        element.play = () => {
          element.dataset.playCalls = String(Number(element.dataset.playCalls) + 1);
          return play();
        };
      });

      holdAudio = true;
      try {
        await button("Play sentence").click();
        await renewalStarted.promise;
        await transcript.click();
        await expect(button("Loading audio…")).toHaveCount(0);
      } finally {
        releaseRenewal.resolve();
      }
      await expect(button("Play all")).toBeVisible();
      expect(await abandoned.evaluate((element: HTMLAudioElement) => ({
        paused: element.paused, playCalls: element.dataset.playCalls,
      }))).toEqual({ paused: true, playCalls: "0" });
      await abandoned.dispose();
      await dictation.click();
      await expect(answer).toHaveValue(draft);
      await page.setViewportSize({ width: 1280, height: 800 });
      await answer.fill("Draft before leaving practice");
      await page.getByRole("navigation", { name: "Main navigation" }).getByRole("link", { name: "Overview" }).click();
      await expect(page).toHaveURL(/\/dashboard$/);
      await page.goto(`/learn/exercises/${sample.id}`);
      await expect(answer).toHaveValue("Draft before leaving practice");
    });
  });
});

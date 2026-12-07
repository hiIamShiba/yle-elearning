import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

async function withPracticeStudent(page: Page, run: (sample: { id: string; title: string }, userId: string) => Promise<void>) {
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
  const user = await db.auth.admin.createUser({ email, password, email_confirm: true });
  if (user.error) throw user.error;
  try {
    const enrollment = await db.from("enrollments").insert({ course_id: course.data.id, user_id: user.data.user.id, status: "active" });
    if (enrollment.error) throw enrollment.error;
    await page.goto("/login");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
    await run(sample.data, user.data.user.id);
  } finally {
    const deleted = await db.auth.admin.deleteUser(user.data.user.id);
    if (deleted.error) throw deleted.error;
  }
}

test.describe("Sentence dictation practice", () => {
  test.skip(process.env.E2E_DICTATION !== "1", "Requires the published B1 study pilot and audio");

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
      await page.screenshot({ path: ".tmp/qa/dictation-study-transcript.png" });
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
      await page.screenshot({ path: ".tmp/qa/dictation-study-check-mobile.png", fullPage: true });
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

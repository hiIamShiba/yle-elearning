import { expect, test } from "@playwright/test";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

test("staff can review individual clips of the PET pilot without creating attempts", async ({ page }) => {
  const email = process.env.E2E_TEACHER_EMAIL;
  const password = process.env.E2E_TEACHER_PASSWORD;
  test.skip(process.env.E2E_PET_PREVIEW !== "1" || !email || !password,
    "Requires a seeded teacher with access to the PET Test 1 Part 1 draft.");
  const checkAll = process.env.E2E_PET_ALL_CLIPS === "1";
  test.setTimeout(checkAll ? 900_000 : 120_000);
  const db = getSupabaseAdminClient();
  const { data: exercise, error } = await db.from("exercises").select("id")
    .eq("exercise_type", "dictation").eq("slug", "listening-test-01-part-1-dictation").single();
  if (error) throw error;
  const { data: rows, error: itemError } = await db.from("exercise_items")
    .select("position, media_segments(start_ms,end_ms)").eq("exercise_id", exercise.id).order("position");
  if (itemError) throw itemError;
  expect(rows.length).toBeGreaterThan(2);
  const attempts = async () => {
    const result = await db.from("attempts").select("id", { count: "exact", head: true }).eq("exercise_id", exercise.id);
    if (result.error) throw result.error;
    return result.count;
  };
  const before = await attempts();
  await page.goto("/login");
  await page.getByLabel("Email").fill(email!);
  await page.getByLabel("Password").fill(password!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/teacher$/, { timeout: 30_000 });
  await page.goto(`/teacher/exercises/${exercise.id}/preview`);
  await expect(page.getByRole("button", { name: /^Play clip / })).toHaveCount(rows.length);
  await page.getByRole("button", { name: "Show grading key" }).click();
  await expect(page.getByText("Grading key transcript", { exact: true })).toHaveCount(rows.length);
  const audio = page.locator("audio");
  await expect(audio).toHaveCount(1);
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    const indices = checkAll && width === 1280 ? rows.keys() : [0, Math.floor(rows.length / 2), rows.length - 1];
    for (const index of indices) {
      const { position, media_segments: segment } = rows[index];
      if (!segment) throw new Error("Missing segment");
      const play = page.getByRole("button", { name: `Play clip ${position}`, exact: true });
      await play.click();
      await expect.poll(() => audio.evaluate((el: HTMLAudioElement, { start_ms, end_ms }) =>
        !el.paused && el.currentTime * 1000 >= start_ms - 1 && el.currentTime * 1000 < end_ms, segment),
      { timeout: 15_000, intervals: [50, 100] }).toBe(true);
      await expect(play).toBeVisible({ timeout: 15_000 });
      expect(await audio.evaluate((el: HTMLAudioElement) => el.currentTime)).toBeCloseTo(segment.start_ms / 1000, 2);
    }
  }
  expect(await attempts()).toBe(before);
});

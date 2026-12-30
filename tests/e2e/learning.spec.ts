import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { expect, test, type Page } from "@playwright/test";

const RUN = process.env.E2E_AUTH === "1";
const PASSWORD = "e2e-learning-password-1";
const fixture = { users: [] as string[], emails: [] as string[], course: "", skill: "", exercise: "", hidden: "", attempt: "", slug: `e2e-learning-${randomUUID()}`, skillCode: `E2E_${randomUUID()}` };
function admin() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
}
async function login(page: Page, index: number) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(fixture.emails[index]);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });
}

test.describe("student learning and saved progress", () => {
  test.skip(!RUN, "Set E2E_AUTH=1 to run learning tests against a live project");
  test.beforeAll(async () => {
    const db = admin();
    const prefix = process.env.E2E_EMAIL_PREFIX ?? "e2e-";
    if (prefix.length < 4 || !/[-_.+]$/.test(prefix)) throw new Error("Unsafe E2E_EMAIL_PREFIX");
    for (let index = 0; index < 2; index++) {
      const email = `${prefix}learning-${randomUUID()}@example.com`;
      const result = await db.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
      if (result.error || !result.data.user) throw result.error ?? new Error("No fixture user");
      fixture.users.push(result.data.user.id);
      fixture.emails.push(email);
    }
    const course = await db.from("courses").insert({ slug: fixture.slug, name: "E2E learning course", is_published: true }).select("id").single();
    if (course.error) throw course.error;
    fixture.course = course.data.id;
    const skill = await db.from("skills").insert({ code: fixture.skillCode, name: "E2E listening skill" }).select("id").single();
    if (skill.error) throw skill.error;
    fixture.skill = skill.data.id;
    const link = await db.from("course_skills").insert({ course_id: fixture.course, skill_id: fixture.skill });
    if (link.error) throw link.error;
    const enroll = await db.from("enrollments").insert({ user_id: fixture.users[0], course_id: fixture.course, status: "active" });
    if (enroll.error) throw enroll.error;
    for (const published of [true, false]) {
      const exercise = await db.from("exercises").insert({ course_id: fixture.course, skill_id: fixture.skill, slug: `${fixture.slug}-${published}`, title: published ? "E2E saved practice" : "E2E hidden practice", exercise_type: "dictation", is_published: published, created_by: fixture.users[0], permission_status: "owned" }).select("id").single();
      if (exercise.error) throw exercise.error;
      if (published) fixture.exercise = exercise.data.id; else fixture.hidden = exercise.data.id;
    }
    const attempts = await db.from("attempts").insert([
      { user_id: fixture.users[0], exercise_id: fixture.exercise, course_id: fixture.course, score: 0.8, max_score: 1, submitted_at: new Date().toISOString(), is_completed: true, review_unlocked: true },
      { user_id: fixture.users[0], exercise_id: fixture.exercise, course_id: fixture.course, score: 0.4, max_score: 1, submitted_at: new Date().toISOString(), is_completed: true, review_unlocked: true },
    ]).select("id");
    if (attempts.error) throw attempts.error;
    fixture.attempt = attempts.data[0].id;
  });
  test.afterAll(async () => {
    const db = admin();
    for (const id of fixture.users) {
      const result = await db.from("attempts").delete().eq("user_id", id);
      if (result.error) throw result.error;
    }
    for (const id of [fixture.exercise, fixture.hidden].filter(Boolean)) {
      const result = await db.from("exercises").delete().eq("id", id);
      if (result.error) throw result.error;
    }
    if (fixture.course) {
      const result = await db.from("courses").delete().eq("id", fixture.course);
      if (result.error) throw result.error;
    }
    if (fixture.skill) {
      const result = await db.from("skills").delete().eq("id", fixture.skill);
      if (result.error) throw result.error;
    }
    for (const id of fixture.users) {
      const result = await db.auth.admin.deleteUser(id);
      if (result.error) throw result.error;
    }
  });

  test("browses published content and retains best scores and every attempt after reload", async ({ page }) => {
    await login(page, 0);
    await expect(page.getByRole("heading", { name: "Dashboard", exact: true })).toBeVisible();
    await page.screenshot({ path: ".tmp/qa/student-desktop.png", fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByRole("navigation", { name: "Main navigation" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: ".tmp/qa/student-mobile.png", fullPage: true });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/learn");
    const course = page.locator("article").filter({ hasText: "E2E learning course" });
    await expect(course.getByText("1 of 1 completed", { exact: true })).toBeVisible();
    await course.getByRole("link", { name: "Open course" }).click();
    await expect(page).toHaveURL(new RegExp(`/learn/courses/${fixture.slug}$`));
    await expect(page.getByText("1 exercise · 1 completed", { exact: true })).toBeVisible();
    await page.getByRole("link", { name: /E2E listening skill/ }).click();
    await expect(page.getByRole("heading", { name: "E2E saved practice" })).toBeVisible();
    await expect(page.getByText("Completed · Best 80%", { exact: true })).toBeVisible();
    await expect(page.getByText("E2E hidden practice")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Practice again" })).toHaveAttribute("href", `/learn/exercises/${fixture.exercise}`);
    await page.reload();
    await expect(page.getByText("Completed · Best 80%", { exact: true })).toBeVisible();
    await page.goto("/history");
    await expect(page.getByRole("link", { name: "E2E saved practice", exact: true })).toHaveCount(2);
    await page.goto(`/history/${fixture.attempt}`);
    await expect(page.getByRole("heading", { name: "E2E saved practice" })).toBeVisible();
    await expect(page.getByText("80%", { exact: true })).toBeVisible();
  });

  test("can reach older attempts beyond the first history page", async ({ page }) => {
    const db = admin();
    const inserted = await db.from("attempts").insert(Array.from({ length: 31 }, () => ({
      user_id: fixture.users[1], exercise_id: fixture.exercise, course_id: fixture.course,
      submitted_at: new Date().toISOString(), is_completed: true, score: 1, max_score: 1,
    }))).select("id");
    if (inserted.error) throw inserted.error;
    try {
      await login(page, 1);
      await page.goto("/history");
      await expect(page.getByRole("link", { name: "View result" })).toHaveCount(30);
      await page.getByRole("link", { name: "Older attempts" }).click();
      await expect(page.getByRole("link", { name: "View result" })).toHaveCount(1);
      await page.getByRole("link", { name: "Newer attempts" }).click();
      await expect(page.getByRole("link", { name: "View result" })).toHaveCount(30);
    } finally {
      const removed = await db.from("attempts").delete().in("id", inserted.data.map(row => row.id));
      if (removed.error) throw removed.error;
    }
  });

  test("keeps another student's history private", async ({ page }) => {
    await login(page, 1);
    await page.goto("/history");
    await expect(page.getByRole("heading", { name: "Make your first attempt" })).toBeVisible();
    await page.goto(`/history/${fixture.attempt}`);
    // Streaming layouts may send HTTP 200 before notFound() resolves. Assert the user-facing denial.
    await expect(page.getByRole("heading", { name: /back on track|404/i })).toBeVisible();
    await expect(page.getByText("80%", { exact: true })).toHaveCount(0);
  });

  test("keeps practice first and navigation clear across learner screens", async ({ page }) => {
    test.setTimeout(90_000);
    await login(page, 0);
    const nav = page.getByRole("navigation", { name: "Main navigation", exact: true });
    for (const width of [360, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      if (width < 1024) await nav.getByRole("button", { name: "Navigation menu" }).click();
      await expect(nav.getByRole("link", { name: "Overview", exact: true })).toHaveAttribute("aria-current", "page");
      await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
      if (width < 1024) await page.keyboard.press("Escape");
      const practice = await page
        .getByRole("heading", { name: /Ready for your next (listening|practice) session\?/ })
        .boundingBox();
      const summary = await page.getByRole("heading", { name: "Your progress", exact: true }).boundingBox();
      if (width < 1280) {
        expect(practice!.y).toBeLessThan(summary!.y);
        const courses = await page.getByRole("heading", { name: "Your courses", exact: true }).boundingBox();
        expect(courses!.y).toBeLessThan(summary!.y);
      } else expect(practice!.x).toBeLessThan(summary!.x);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ path: `.tmp/qa/academy-dashboard-${width}.png`, fullPage: true });
    }
    for (const [route, title, capture] of [
      ["/learn", "Courses", "courses"],
      [`/learn/courses/${fixture.slug}`, "E2E learning course", "course"],
      [`/learn/courses/${fixture.slug}/${fixture.skillCode}`, "E2E listening skill", "skill"],
    ]) {
      await page.goto(route);
      await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
      await expect(nav.getByRole("link", { name: "My learning", exact: true })).toHaveAttribute("aria-current", "page");
      await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
      for (const width of [360, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        await page.screenshot({ path: `.tmp/qa/academy-${capture}-${width}.png`, fullPage: true });
      }
    }
    await nav.getByRole("link", { name: "Attempt history", exact: true }).click();
    await expect(nav.getByRole("link", { name: "Attempt history", exact: true })).toHaveAttribute("aria-current", "page");
  });
});

import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import { importExerciseDraft } from "@/features/content/import-exercise";
import { publishExercise } from "@/features/content/publish-exercise";
import type { StructuredExerciseImport } from "@/features/exercises/contracts/types";

const RUN = process.env.E2E_AUTH === "1";
const PASSWORD = "e2e-vocab-password-1";

function admin() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

test.describe("vocabulary flashcards and review games", () => {
  test.skip(!RUN, "Set E2E_AUTH=1 to run vocab E2E against a local project");

  const stamp = randomUUID();
  const courseSlug = `e2e-vocab-${stamp}`;
  let teacherId = "";
  let studentId = "";
  let studentEmail = "";
  let courseId = "";
  let skillId = "";
  let createdVocabSkill = false;
  let mainDeckId = "";
  let oneCardDeckId = "";

  test.beforeAll(async () => {
    const db = admin();
    const prefix = process.env.E2E_EMAIL_PREFIX ?? "e2e-";
    if (prefix.length < 4 || !/[-_.+]$/.test(prefix)) throw new Error("Unsafe E2E_EMAIL_PREFIX");

    const tRes = await db.auth.admin.createUser({
      email: `${prefix}vocab-teacher-${stamp}@example.com`,
      password: PASSWORD,
      email_confirm: true,
    });
    if (tRes.error || !tRes.data.user) throw tRes.error ?? new Error("No teacher");
    teacherId = tRes.data.user.id;
    await db.from("profiles").update({ role: "teacher" }).eq("id", teacherId);

    studentEmail = `${prefix}vocab-student-${stamp}@example.com`;
    const sRes = await db.auth.admin.createUser({
      email: studentEmail,
      password: PASSWORD,
      email_confirm: true,
    });
    if (sRes.error || !sRes.data.user) throw sRes.error ?? new Error("No student");
    studentId = sRes.data.user.id;

    const course = await db
      .from("courses")
      .insert({ slug: courseSlug, name: "E2E Vocabulary Course", is_published: true })
      .select("id")
      .single();
    if (course.error) throw course.error;
    courseId = course.data.id;

    const existingSkill = await db.from("skills").select("id").eq("code", "VOCABULARY").maybeSingle();
    if (existingSkill.data) {
      skillId = existingSkill.data.id;
    } else {
      const createdSkill = await db.from("skills").insert({ code: "VOCABULARY", name: "Vocabulary" }).select("id").single();
      if (createdSkill.error) throw createdSkill.error;
      skillId = createdSkill.data.id;
      createdVocabSkill = true;
    }
    const link = await db.from("course_skills").insert({ course_id: courseId, skill_id: skillId });
    if (link.error) throw link.error;

    await db.from("teacher_courses").insert({ teacher_id: teacherId, course_id: courseId });
    await db.from("enrollments").insert({ user_id: studentId, course_id: courseId, status: "active" });

    const coloursPath = join(
      process.cwd(),
      "content",
      "b1-preliminary",
      "vocabulary",
      "vocab-topic-02-colours.json",
    );
    const coloursDeck = JSON.parse(readFileSync(coloursPath, "utf8")) as StructuredExerciseImport;
    coloursDeck.courseSlug = courseSlug;
    coloursDeck.slug = `e2e-colours-${stamp}`;
    // Shorten to 3 cards including duplicate Vietnamese meaning ("vàng") + variant ("wool(len)").
    coloursDeck.items = [
      {
        stableKey: "c1",
        partKey: coloursDeck.parts[0].partKey,
        position: 1,
        itemKind: "study_card",
        content: { kind: "study_card", headword: "gold", meaningVi: "vàng", ipa: "/ɡəʊld/" },
      },
      {
        stableKey: "c2",
        partKey: coloursDeck.parts[0].partKey,
        position: 2,
        itemKind: "study_card",
        content: { kind: "study_card", headword: "yellow", meaningVi: "vàng", ipa: "/ˈjeləʊ/" },
      },
      {
        stableKey: "c3",
        partKey: coloursDeck.parts[0].partKey,
        position: 3,
        itemKind: "study_card",
        content: {
          kind: "study_card",
          headword: "wool(len)",
          variants: ["wool", "woollen"],
          meaningVi: "len",
          ipa: "/ˈwʊlən/",
        },
      },
    ];

    const importedMain = await importExerciseDraft(db, coloursDeck, { id: teacherId, role: "teacher" });
    mainDeckId = importedMain.exerciseId;
    await publishExercise(db, mainDeckId, { id: teacherId, role: "teacher" });

    const oneCardDeck: StructuredExerciseImport = {
      ...coloursDeck,
      slug: `e2e-one-card-${stamp}`,
      title: "One Card Deck",
      items: [coloursDeck.items[2]].map((item) => ({ ...item, position: 1 })),
    };
    const importedOne = await importExerciseDraft(db, oneCardDeck, { id: teacherId, role: "teacher" });
    oneCardDeckId = importedOne.exerciseId;
    await publishExercise(db, oneCardDeckId, { id: teacherId, role: "teacher" });
  });

  test.afterAll(async () => {
    const db = admin();
    if (studentId) {
      await db.from("study_completions").delete().eq("user_id", studentId);
      await db.from("attempts").delete().eq("user_id", studentId);
    }
    for (const id of [mainDeckId, oneCardDeckId].filter(Boolean)) {
      await db.from("exercises").delete().eq("id", id);
    }
    if (courseId) await db.from("courses").delete().eq("id", courseId);
    if (createdVocabSkill && skillId) await db.from("skills").delete().eq("id", skillId);
    if (studentId) await db.auth.admin.deleteUser(studentId);
    if (teacherId) await db.auth.admin.deleteUser(teacherId);
  });

  test("supports direct games, keyboard flashcards without inflating accuracy, and one-card decks", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill(studentEmail);
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard$/, { timeout: 30_000 });

    // Direct game access from Vocabulary skill page on a fresh account.
    await page.goto(`/learn/courses/${courseSlug}/VOCABULARY`);
    await expect(page.getByRole("heading", { name: "Topic 2: Colours" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Choose the meaning" }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Type the word" }).first()).toBeVisible();

    // Keyboard-only Flashcards completion on main deck.
    await page.goto(`/learn/exercises/${mainDeckId}?mode=flashcards`);
    await expect(page.getByText("Card 1 of 3")).toBeVisible();
    await expect(async () => {
      await page.keyboard.press("Space");
      await expect(page.getByRole("button", { name: "Know it (1)" })).toBeVisible({ timeout: 500 });
    }).toPass({ timeout: 10_000 });
    await page.keyboard.press("1");
    await expect(page.getByText("Card 2 of 3")).toBeVisible();
    await page.keyboard.press("Space");
    await page.keyboard.press("2");
    await expect(page.getByText("Card 3 of 3")).toBeVisible();
    await page.keyboard.press("Space");
    await page.keyboard.press("1");

    await expect(page.getByRole("heading", { name: "Batch complete" })).toBeVisible();
    await expect(page.getByText("Know it: 2 · Review again: 1")).toBeVisible();
    await expect(page.getByText(/does not alter scored accuracy/)).toBeVisible();

    // Confirm dashboard accuracy stays "—" after flashcards only.
    await page.goto("/dashboard");
    const progressCard = page.getByRole("region", { name: "Learning progress" });
    await expect(progressCard).toContainText("Average accuracy—");

    // One-card deck: Flashcards and Type the word work; Choose the meaning explains cleanly.
    await page.goto(`/learn/exercises/${oneCardDeckId}?mode=choose-meaning`);
    await expect(page.getByText(/needs at least two distinct Vietnamese meanings/)).toBeVisible();
    await page.getByRole("link", { name: "Open Type the word" }).click();
    await expect(page.getByText("Word 1 of 1")).toBeVisible();
    await expect(page.getByText(/Accepted:/)).toHaveCount(0);
    await page.getByLabel("English word").fill("woolen");
    await page.getByRole("button", { name: "Finish round" }).click();
    await expect(page.getByText("Score: 1 / 1")).toBeVisible();
    await expect(page.getByText(/Accepted:.*woolen/)).toBeVisible();
    await page.getByRole("region", { name: "Type the word" }).getByRole("link", { name: "View latest result" }).click();
    await expect(page).toHaveURL(/\/history\/[a-f0-9-]+$/);
    await expect(page.getByText("100%", { exact: true })).toBeVisible();
  });
});

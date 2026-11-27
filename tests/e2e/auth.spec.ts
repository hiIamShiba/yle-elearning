import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

/**
 * Auth flow coverage for Phase 01.
 *
 * Public registration is disabled on the project (`disable_signup`), so these tests do
 * not sign up through the UI. They provision throwaway accounts with the service role,
 * exactly as a teacher would, then exercise the real sign-in flow through the form.
 */

const RUN = process.env.E2E_AUTH === "1";

// Every address this suite creates starts with this prefix so `pnpm test:e2e:cleanup`
// can find and remove them.
const EMAIL_PREFIX = process.env.E2E_EMAIL_PREFIX ?? "e2e-";

const teacherEmail = process.env.E2E_TEACHER_EMAIL;
const teacherPassword = process.env.E2E_TEACHER_PASSWORD;

const PASSWORD = "e2e-password-1";

type Role = "student" | "teacher" | "admin";

function adminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}

function uniqueEmail(label: string): string {
  return `${EMAIL_PREFIX}${label}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
}

/** Creates a confirmed user with a role, mirroring what the seed script does. */
async function provision(label: string, role: Role = "student"): Promise<string> {
  const admin = adminClient();
  const email = uniqueEmail(label);

  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
  });
  if (error || !data.user) throw error ?? new Error("no user returned");

  if (role !== "student") {
    const { error: promoteError } = await admin
      .from("profiles")
      .update({ role })
      .eq("id", data.user.id);
    if (promoteError) throw promoteError;
  }

  return email;
}

async function signIn(page: import("@playwright/test").Page, email: string, password = PASSWORD) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test.describe("registration is closed", () => {
  test.skip(!RUN, "Set E2E_AUTH=1 to run auth tests against a live project");

  test("the signup page directs users to their teacher", async ({ page }) => {
    await page.goto("/signup");
    await expect(
      page.getByRole("heading", { name: /Accounts are created by your teacher/ }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Create account" })).toHaveCount(0);
  });

  test("the public endpoint refuses to create accounts", async () => {
    const response = await fetch(
      `${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/signup`,
      {
        method: "POST",
        headers: {
          apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ email: uniqueEmail("blocked"), password: PASSWORD }),
      },
    );
    expect(response.status).toBe(422);
    expect((await response.json()).error_code).toBe("signup_disabled");
  });

  test("no signup link is offered", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByRole("link", { name: /Create one|Sign up/ })).toHaveCount(0);

    await page.goto("/");
    await expect(page.getByRole("link", { name: /Create account/ })).toHaveCount(0);
  });
});

test.describe("sign in", () => {
  test.skip(!RUN, "Set E2E_AUTH=1 to run auth tests against a live project");

  test("signs a student in and shows their role", async ({ page }) => {
    const email = await provision("signin");

    await signIn(page, email);

    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();
    await expect(page.getByTestId("role")).toHaveText("student");
  });

  test("does not reveal whether an email exists", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill(uniqueEmail("nobody"));
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();

    await expect(page.getByTestId("auth-error")).toHaveText("Invalid email or password.");
  });

  test("rejects a wrong password", async ({ page }) => {
    const email = await provision("wrongpass");

    await page.goto("/login");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill("definitely-not-the-password");
    await page.getByRole("button", { name: "Sign in" }).click();

    await expect(page.getByTestId("auth-error")).toHaveText("Invalid email or password.");
    await expect(page).toHaveURL(/\/login$/);
  });

  test("blocks submission when the email is malformed", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email").fill("not-an-email");
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();

    // The input is type=email, so the browser rejects it before the Server Action runs.
    // Asserting the form holds is the real behaviour; the Zod rule is covered in
    // src/lib/auth/__tests__/schemas.test.ts, and a genuine server rejection is proven
    // by the wrong-password test above.
    await expect(page).toHaveURL(/\/login$/);
  });

  test("keeps the session across a reload", async ({ page }) => {
    const email = await provision("persist");

    await signIn(page, email);
    await expect(page).toHaveURL(/\/dashboard$/);

    await page.reload();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();
  });

  test("signs out and loses access again", async ({ page }) => {
    const email = await provision("signout");

    await signIn(page, email);
    await expect(page).toHaveURL(/\/dashboard$/);

    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login/);

    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);
  });
});

test.describe("route protection", () => {
  test.skip(!RUN, "Set E2E_AUTH=1 to run auth tests against a live project");

  test("redirects an unauthenticated visitor away from a protected route", async ({ page }) => {
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);
  });

  test("redirects an unauthenticated visitor away from the teacher route", async ({ page }) => {
    await page.goto("/teacher");
    await expect(page).toHaveURL(/\/login/);
  });
});

test.describe("role gate", () => {
  test.skip(!RUN, "Set E2E_AUTH=1 to run auth tests against a live project");

  test("blocks a student from the teacher route", async ({ page }) => {
    const email = await provision("student");

    await signIn(page, email);
    await expect(page).toHaveURL(/\/dashboard$/);

    await page.goto("/teacher");
    await expect(page).toHaveURL(/\/forbidden$/);
    await expect(
      page.getByRole("heading", { name: /Not available for your account/ }),
    ).toBeVisible();
  });

  test("admits a provisioned teacher", async ({ page }) => {
    const email = await provision("teacher", "teacher");

    await signIn(page, email);
    await expect(page).toHaveURL(/\/dashboard$/);

    await page.goto("/teacher");
    await expect(page).toHaveURL(/\/teacher$/);
    await expect(page.getByTestId("role")).toHaveText("teacher");
  });

  test("teaching navigation identifies the current tool on desktop and mobile", async ({ page }) => {
    test.setTimeout(90_000);
    await signIn(page, await provision("navigation", "teacher"));
    await expect(page).toHaveURL(/\/dashboard$/);
    const nav = page.getByRole("navigation", { name: "Main navigation", exact: true });
    for (const [route, label, title, capture] of [
      ["/teacher", "Teaching workspace", "Teacher area", "teacher"],
      ["/teacher/groups", "Class groups", "Class groups", "groups"],
      ["/teacher/audio", "Audio library", "Audio", "audio"],
    ]) {
      await page.goto(route);
      await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
      await expect(nav.getByRole("link", { name: label, exact: true })).toHaveAttribute("aria-current", "page");
      await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
      for (const width of [360, 768, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        await page.screenshot({ path: `.tmp/qa/academy-${capture}-${width}.png`, fullPage: true });
      }
    }
    await page.setViewportSize({ width: 360, height: 900 });
    const toggle = nav.getByRole("button", { name: "Navigation menu", exact: true });
    await expect(toggle).toContainText("Audio library");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await toggle.focus();
    await page.keyboard.press("Enter");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    const groups = nav.getByRole("link", { name: "Class groups", exact: true });
    await expect(groups).toBeVisible();
    await page.screenshot({ path: ".tmp/qa/academy-mobile-navigation.png", fullPage: true });
    await groups.focus();
    await page.keyboard.press("Escape");
    await expect(toggle).toBeFocused();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await toggle.click();
    await groups.click();
    await expect(page).toHaveURL(/\/teacher\/groups$/);
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(toggle).toContainText("Class groups");
    await page.getByRole("button", { name: "Sign out", exact: true }).filter({ visible: true }).click();
    await expect(page).toHaveURL(/\/login/);
  });

  test("admits the seeded teacher account", async ({ page }) => {
    test.skip(
      !teacherEmail || !teacherPassword,
      "Set E2E_TEACHER_EMAIL and E2E_TEACHER_PASSWORD to check the seeded account",
    );

    await signIn(page, teacherEmail!, teacherPassword!);
    await expect(page).toHaveURL(/\/dashboard$/);

    await page.goto("/teacher");
    await expect(page).toHaveURL(/\/teacher$/);
  });
});

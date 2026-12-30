import { expect, test } from "@playwright/test";

test("home page redirects to the login page", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});

test("about page is reachable and describes the platform", async ({ page }) => {
  await page.goto("/about");
  await expect(page.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login");
  await expect(
    page.getByRole("heading", { name: "English Learning Platform" }),
  ).toBeVisible();
});

test("sign-in fits a narrow screen and provides a path to help", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await expect(page.getByLabel("Email")).toBeVisible();
  await expect(page.getByLabel("Password")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole("link", { name: "About the platform" }).click();
  await expect(page).toHaveURL(/\/about$/);
});

test("unknown pages offer a way back", async ({ page }) => {
  await page.goto("/page-that-does-not-exist");
  await expect(page.getByRole("heading", { name: "Let’s get you back on track" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Back to dashboard" })).toHaveAttribute("href", "/dashboard");
});

test("a stalled sign-in can check the session without sending the password twice", async ({ page }) => {
  let submissions = 0;
  let release!: () => void;
  const blocked = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/login?next=*", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    submissions++;
    await blocked;
    await route.abort();
  });
  try {
    await page.goto("/login?next=%2Fhistory");
    await page.getByLabel("Email").fill("learner@example.com");
    await page.getByLabel("Password").fill("offline-test-password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("button", { name: "Signing in…" })).toBeDisabled();
    const check = page.getByRole("button", { name: "Check sign-in status" });
    await expect(check).toBeHidden();
    await expect(check).toBeVisible({ timeout: 12_000 });
    await check.click();
    await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeEnabled();
    await expect(page).toHaveURL(/\/login\?next=%2Fhistory$/);
    await expect(page.getByLabel("Password")).toHaveValue("");
    expect(submissions).toBe(1);
  } finally {
    release();
  }
});

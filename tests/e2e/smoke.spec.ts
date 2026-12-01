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

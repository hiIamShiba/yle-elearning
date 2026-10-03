import { expect, test } from "@playwright/test";

test("home page redirects to the login page", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});

test("about page is reachable and describes the platform", async ({ page }) => {
  await page.goto("/about");
  await expect(
    page.getByRole("heading", { name: "English Learning Platform" }),
  ).toBeVisible();
});

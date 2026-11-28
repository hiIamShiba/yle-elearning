import { expect, test } from "@playwright/test";

for (const width of [360, 768, 1440]) {
  test(`branded sign-in stays usable at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/login");
    const logo = page.getByRole("img", { name: "Y.L.E Foreign Language Skill Academy" }).filter({ visible: true }).first();
    await expect(logo).toBeVisible();
    await expect.poll(() => logo.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
    for (const label of ["Email", "Password"]) {
      const field = page.getByLabel(label, { exact: true });
      await expect(field).toBeVisible();
      const bounds = await field.boundingBox();
      expect(bounds!.height).toBeGreaterThanOrEqual(44);
      expect(bounds!.x).toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
    }
    const submit = page.getByRole("button", { name: "Sign in", exact: true });
    expect((await submit.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: `.tmp/qa/ui-login-${width}.png`, fullPage: true });
  });
}

test("sign-in retains keyboard access and closed registration", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).focus();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Password", { exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeFocused();
  await page.goto("/signup");
  await expect(page.getByRole("heading", { name: "Accounts are created by an administrator" })).toBeVisible();
  await expect(page.getByRole("textbox")).toHaveCount(0);
});

test("about page keeps academy branding and sign-in accessible on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 900 });
  await page.goto("/about");
  await expect(page.getByRole("img", { name: "Y.L.E Foreign Language Skill Academy" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: ".tmp/qa/ui-about-mobile.png", fullPage: true });
  await page.getByRole("link", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
});

test("sign-in remains legible with dark tokens and reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/login");
  await page.locator("html").evaluate(element => element.classList.add("dark"));
  await page.getByLabel("Email", { exact: true }).fill("learner@example.com");
  await page.getByLabel("Password", { exact: true }).fill("practice-password");
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: ".tmp/qa/academy-login-dark.png", fullPage: true });
});

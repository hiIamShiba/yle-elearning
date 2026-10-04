import { existsSync } from "node:fs";
import { join } from "node:path";
import { loadEnvFile } from "node:process";

import { defineConfig } from "@playwright/test";

/**
 * Makes `.env.local` visible to the **Playwright process**, not just the dev server.
 *
 * `tests/e2e/media.spec.ts` imports the Supabase admin client into the test process, and Node does
 * not read `.env.local`, so the documented `E2E_MEDIA=1 pnpm test:e2e` failed with "Invalid
 * environment configuration: SUPABASE_SERVICE_ROLE_KEY" — a misleading error, since the key is
 * present in the file and simply never reached the process. The Next dev server Playwright spawns
 * *does* read it, which is exactly why only the test process broke.
 *
 * This is the same solution as `src/lib/media/__tests__/setup-env.ts`, which does it for the Vitest
 * integration suite, and it is Node's own loader for the same reason documented there: no
 * dependency is added to save a few lines.
 */
function loadLocalEnvIntoProcessEnv(): void {
  const envFile = join(process.cwd(), ".env.local");

  // CI has no `.env.local`, and the media suite is gated off there, so a missing file is expected
  // rather than a crash.
  if (!existsSync(envFile)) return;

  // Already-set variables are left untouched by the loader, which is what makes a real environment
  // — CI, a shell export, the temp runner — always win over the file.
  loadEnvFile(envFile);
}

// Loaded at config time, before any test file is imported, because the import is what needs it.
loadLocalEnvIntoProcessEnv();

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000";

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL,
    trace: "on-first-retry",
  },
  webServer: process.env.PLAYWRIGHT_BASE_URL
    ? undefined
    : {
        command: "pnpm dev",
        url: baseURL,
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
      },
});

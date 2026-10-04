import { existsSync } from "node:fs";
import { join } from "node:path";
import { loadEnvFile } from "node:process";

/**
 * Makes `.env.local` visible to the database-backed suite.
 *
 * Vitest leaves `.env.local` out of `process.env`, so without this the suite fails with
 * "Invalid environment configuration: SUPABASE_SERVICE_ROLE_KEY" — a misleading error, since
 * the key is present in the file and simply never reached the process.
 *
 * Node's own loader is used rather than Vite's `loadEnv`: `vitest/config` does not re-export
 * it in Vitest 5, and `vite` is not a declared dependency of this project, so it is not
 * resolvable from here. Adding it as a dependency to save a few lines would violate
 * AGENTS.md section 5.
 */
export function loadLocalEnvIntoProcessEnv(): void {
  const envFile = join(process.cwd(), ".env.local");

  // CI has no `.env.local` and supplies no credentials, so the suite is expected to skip
  // itself there rather than crash on a missing file.
  if (!existsSync(envFile)) return;

  // Already-set variables are left untouched by the loader, which is what makes a real
  // environment — CI, a shell export, the temp runner — always win over the file.
  loadEnvFile(envFile);
}

// A setup file is executed for its side effects, so the function is invoked here as well as
// exported. It stays exported so the behaviour itself can be exercised directly.
loadLocalEnvIntoProcessEnv();

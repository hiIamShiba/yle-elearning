import path from "node:path";
import { defineConfig } from "vitest/config";

/**
 * Database-backed suite. Runs against whichever project the environment points at, so
 * the same tests exercise the local stack for iteration and the hosted project for
 * sign-off. Requires real credentials in `.env.local`.
 */
export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
    },
  },
  test: {
    environment: "node",
    // `.env.local` is not loaded into `process.env` by Vitest, so the credentials the
    // fixtures need are absent unless something reads the file. The setup file does.
    setupFiles: ["src/lib/media/__tests__/setup-env.ts"],
    include: ["src/**/__tests__/**/*.integration.test.{ts,tsx}"],
    testTimeout: 30_000,
    hookTimeout: 30_000,
    // Shared fixtures live in one database, so parallel files would collide.
    fileParallelism: false,
  },
});

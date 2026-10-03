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
    include: ["src/**/__tests__/**/*.integration.test.{ts,tsx}"],
    testTimeout: 30_000,
    hookTimeout: 30_000,
    // Shared fixtures live in one database, so parallel files would collide.
    fileParallelism: false,
  },
});

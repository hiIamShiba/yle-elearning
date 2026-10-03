import path from "node:path";
import { defineConfig } from "vitest/config";

/**
 * Unit suite. Database-backed tests are excluded here and run via `pnpm test:integration`
 * so CI, which supplies placeholder credentials, stays green without a live project.
 *
 * Integration tests stay beside their modules in the __tests__ directories under src
 * rather than being moved elsewhere, because a test in the wrong directory is silently
 * skipped and reported as a pass.
 */
export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/__tests__/**/*.test.{ts,tsx}"],
    exclude: ["tests/e2e/**", "node_modules/**", "**/*.integration.test.{ts,tsx}"],
  },
});

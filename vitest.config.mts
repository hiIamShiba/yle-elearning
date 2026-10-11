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
    // Two globs, not one. `src/**` holds the unit suite; `scripts/**` holds the tests for the
    // operator scripts, which live outside `src` on purpose (see the header of any of them: Node
    // cannot resolve the `@/*` alias, so `scripts/` builds its own clients). Those scripts carry
    // safety rules -- the `E2E_EMAIL_PREFIX` guard, and the cleanup order that
    // `scripts/cleanup-e2e-all.ts` exists to enforce -- and a rule no test can see is a rule only a
    // reviewer enforces. The second glob is the alternative to leaving those files untested, because
    // a test outside `include` is skipped silently and still reported as a pass. They are imported
    // as siblings (`../cleanup-e2e-all`) rather than through the `@/*` alias, which maps to `src/*`
    // and so cannot reach `scripts/` at all.
    include: ["src/**/__tests__/**/*.test.{ts,tsx}", "scripts/**/__tests__/**/*.test.{ts,tsx}"],
    exclude: ["tests/e2e/**", "node_modules/**", "**/*.integration.test.{ts,tsx}"],
  },
});

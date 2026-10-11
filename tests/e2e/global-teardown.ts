import { spawnSync } from "node:child_process";
import { join } from "node:path";

/**
 * Runs `scripts/cleanup-e2e-all.ts` after every E2E run, so the two cleanup scripts cannot be run in
 * the wrong order and an interrupted run cleans itself up.
 *
 * `media_assets.created_by` is `ON DELETE SET NULL`, so `pnpm test:e2e:cleanup` deletes the auth
 * users without deleting the media rows they created -- it deletes the only link that made those
 * rows findable. After that, `scripts/cleanup-media.ts` can only count them and warn, and the
 * objects behind them sit in a private bucket with no row naming them. That leftover cannot be
 * cleaned up again by anything in this project, and both cleanup scripts already refuse to guess.
 *
 * Ordering was previously prose: a header in each script and a note in `.env.example`, which a
 * person has to read at the moment they can get it wrong. Here the order is enforced by the tool
 * rather than by the reader, and by putting it at the *end* of every run rather than leaving it as
 * a step an operator might remember to take.
 *
 * **This also closes the gap `tests/e2e/media.spec.ts` deliberately leaves open.** That suite keeps
 * its throwaway accounts when it cannot confirm every object it created was deleted, precisely so
 * the rows stay attributable. The accounts then accumulate silently until somebody notices -- with
 * `retries: 2` and `fullyParallel: true`, a single failing test can leave six pairs behind. The
 * trade was correct because a leftover account is removable by prefix sweep and a leftover recording
 * is not; this is what makes the second half of that sentence true without a human having to run the
 * sweep on purpose.
 *
 * **Deliberately not gated on `E2E_MEDIA` or `E2E_AUTH`.** The run that needs cleaning up is the one
 * that was interrupted, and the run that follows it may well be a plain `pnpm test:e2e` with neither
 * variable set. Gating on them would heal only a repeat of the same mistake, which is the case that
 * does not need healing.
 *
 * **Nothing here re-implements the cleanup.** One child process, which is `scripts/cleanup-e2e-all.ts`,
 * which is the same thing `pnpm test:e2e:cleanup:all` runs -- so there is one definition of the order
 * and a manual run cannot drift from the automatic one.
 *
 * **This never fails the run.** Playwright exits non-zero when `globalTeardown` throws, so every
 * failure is caught here and reported on stdout instead. A cleanup error is worth printing -- it is
 * the difference between "the bucket is empty" and "nobody looked" -- but the tests either passed or
 * failed on their own merits, and a failed test is already reported as a failed test. Making the
 * exit code depend on a teardown that runs after the results are in would discard that separation.
 *
 * **`__dirname`, not `import.meta.dirname`.** Playwright loads this file as CommonJS -- `import.meta`
 * throws `SyntaxError: Cannot use 'import.meta' outside a module` here -- so the ESM form that
 * `scripts/cleanup-e2e-all.ts` uses is not available in this one. Recorded because it is a difference
 * between two files that otherwise look like they should be written identically.
 */
export default function globalTeardown(): void {
  // Absolute, because `playwright test` keeps whatever working directory it was invoked from and
  // this runs after the results are in, where a "cannot find module" would be an unexplained
  // failure at the very end of an otherwise green run.
  const script = join(__dirname, "..", "..", "scripts", "cleanup-e2e-all.ts");

  const result = spawnSync(process.execPath, [script], {
    // Inherited so the child inherits the environment `playwright.config.ts` already loaded from
    // `.env.local`, which is how `E2E_EMAIL_PREFIX` reaches both cleanup scripts unchanged. Nothing
    // here reads, sets or defaults that variable: it is the entire safety boundary of the two
    // scripts and the only correct thing this file can do with it is stay out of the way.
    stdio: "inherit",
    // Generous, for the same reason as the runner's own: Supabase and R2 are both remote, and a
    // hang must fail rather than leave `pnpm test:e2e` looking unfinished.
    timeout: 600_000,
  });

  if (result.error !== undefined) {
    console.warn(
      `[e2e teardown] Cleanup could not be started (${result.error.message}). Run ` +
        "pnpm test:e2e:cleanup:all by hand, media first.",
    );
    return;
  }

  if (result.status !== 0) {
    // Reported, not thrown -- see the header. The child's own output is already on stdout directly
    // above this line, so the reason is not repeated here, only the consequence.
    console.warn(
      "[e2e teardown] Cleanup did not complete. Test results are unaffected, but leftover test " +
        "data may still be in the project: run pnpm test:e2e:cleanup:all before deleting any " +
        "throwaway account by hand.",
    );
  }
}

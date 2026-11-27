/**
 * Runs both E2E cleanup scripts, in the only order that is safe.
 *
 *   pnpm test:e2e:cleanup:all
 *
 * **Order is the whole content of this file.** `media_assets.created_by` is `ON DELETE SET NULL`,
 * so deleting an auth user does not delete the rows it created -- it deletes the only thing that
 * made those rows findable. `scripts/cleanup-media.ts` selects on `created_by`, so once the creator
 * is gone its rows are indistinguishable from a real teacher's, it deliberately leaves them alone,
 * and the objects behind them stay in a private bucket that nothing in this project can list. That
 * is the one shape of leftover that cannot be cleaned up again, and running these two scripts in
 * the wrong order is the only way to produce it.
 *
 * It used to be stated in the header of each script and in `.env.example`, which is prose a person
 * has to read at the moment they are about to get it wrong. Here it is a sequence, and
 * `tests/e2e/global-teardown.ts` -- which every `pnpm test:e2e` ends with -- runs the same sequence,
 * so the wrong order is no longer reachable by forgetting rather than by deciding.
 *
 * **The account sweep is skipped when the media sweep did not complete.** `cleanup-media.ts` exits
 * non-zero for exactly the two cases where its work is unfinished: an object delete that failed, and
 * an exception before it could say otherwise. Both keep rows, and a kept row is a row whose object
 * may still be in the bucket. Deleting that row's creator then is the orphan described above, made
 * by the very tool written to prevent it. Failing to finish is a reason to stop, not a reason to
 * continue into the half that cannot be undone. The cost is that accounts accumulate after a
 * broken cleanup, which is the recoverable direction.
 *
 * **Both children are spawned, not imported.** Each script's first act on load is `main()`, so an
 * import would run one cleanup at the point this file was loaded rather than where it is asked for,
 * and the order would stop being a property of this file. Spawning also keeps each script's own
 * output, its own exit code and its own tested boundary intact -- these are two separately reviewed
 * and separately run tools, and this file is a schedule, not a reimplementation.
 *
 * **Nothing here reads, sets or defaults `E2E_EMAIL_PREFIX`.** That variable is the entire safety
 * boundary of both children, they each validate it before deleting anything, and the only correct
 * thing this file can do with it is inherit it and stay out of the way. A default written here
 * would silently override an operator's narrower prefix, which is the one change that could widen
 * the blast radius from "throwaway test accounts" to "every account in the project".
 *
 * Paths come from `import.meta.dirname` rather than `process.cwd()` because the Playwright teardown
 * spawns this file, and `playwright test` runs with whatever working directory it was invoked from.
 * Resolving against the cwd would make the automatic path find no scripts at all whenever that is
 * not the repository root, and the failure would be "cannot find module" at the end of an otherwise
 * green suite.
 */

import { spawnSync } from "node:child_process";
import { join } from "node:path";

/**
 * The two steps, in the order they must run.
 *
 * A named constant rather than two calls one after the other so that the order is a single readable
 * fact -- and so the banner below can be generated from it instead of being another place the order
 * is written down and could disagree with the code.
 *
 * Exported for `scripts/__tests__/cleanup-e2e-all.test.ts`, which asserts the order and the
 * stop-on-failure behaviour below rather than trusting a comment to keep them true. It is not part
 * of any interface: nothing imports this file, it is an entry point, and the only consumer of the
 * export is the test that already has to know the internal shape to test it.
 */
export const STEPS = [
  {
    script: "cleanup-media.ts",
    // Printed immediately before this step runs, which is what makes the ordering observable in a
    // terminal or a CI log rather than merely true. The child's own output follows it, so the two
    // "Looking for ..." lines arrive in the order that matters.
    banner: "media: R2 objects, then the rows naming them, then the catalog rows",
  },
  {
    script: "cleanup-e2e-users.ts",
    banner: "throwaway auth accounts, now that no row is left without a creator",
  },
] as const;

/**
 * Upper bound on one step, in milliseconds.
 *
 * The media step talks to two remote services -- Supabase and R2 -- and a hung request would hang
 * the teardown rather than fail it. Five minutes is far longer than the work needs and short enough
 * that a wedged socket cannot leave `pnpm test:e2e` looking like it never finished.
 */
const STEP_TIMEOUT_MS = 300_000;

/**
 * Runs one cleanup script to completion and reports whether it finished cleanly.
 *
 * `spawnSync` rather than the async form because synchronising is the property: these steps must not
 * overlap, and with inherited stdio the child's lines land on the parent's stdout in the order they
 * were written. Nothing else in the process needs the event loop while this runs -- the Playwright
 * teardown has already finished the tests, and the manual script has nothing else to do -- so
 * blocking costs nothing and makes the ordering structural instead of a matter of awaiting correctly.
 *
 * `stdio` is inherited rather than piped. These scripts report what they removed, and that report
 * is the only evidence an operator has that a bucket reached zero objects; capturing the output and
 * reprinting it later would be the same lines with an extra place for them to be lost.
 *
 * No `env` option, so the child inherits `process.env` wholesale. That is what carries
 * `E2E_EMAIL_PREFIX` through unchanged; see the header.
 */
function runStep(script: string): boolean {
  const result = spawnSync(
    process.execPath,
    [
      // Same flag the individual `package.json` entries use, pointed at this repository rather than
      // at the cwd, for the reason in the header. `--env-file-if-exists` rather than
      // `--env-file` because CI has no `.env.local` and this file must not be the thing that
      // decides a missing file is fatal.
      `--env-file-if-exists=${join(import.meta.dirname, "..", ".env.local")}`,
      join(import.meta.dirname, script),
    ],
    { stdio: "inherit", timeout: STEP_TIMEOUT_MS },
  );

  // Three ways to not finish, reported the same way: `error` is a failure to start at all (no such
  // file, no such Node), `signal` is a child killed by the timeout above, and a non-zero or `null`
  // status is the script's own verdict. Which of the three it was changes nothing for the caller,
  // and the reason has already been printed to the terminal by whoever produced it.
  if (result.error !== undefined) {
    console.error(`[e2e cleanup] Could not run scripts/${script}: ${result.error.message}`);
    return false;
  }

  return result.status === 0;
}

function main(): void {
  for (const [index, step] of STEPS.entries()) {
    console.log(`[e2e cleanup] Step ${index + 1}/${STEPS.length}: ${step.banner}`);

    if (!runStep(step.script)) {
      const isLastStep = index === STEPS.length - 1;

      // Two messages, because the two failures mean opposite things and only one of them is urgent.
      // A media failure leaves rows whose objects may still be in the bucket, and the only thing
      // standing between that and a permanent orphan is not running the account sweep -- so the
      // message has to say that, or an operator sees "skipped" and infers the debris is handled. An
      // account failure is the opposite: the media sweep above it already completed, so every
      // recording is gone and what is left is accounts that the next run removes. Telling that
      // operator that `created_by` was at risk would be alarming them about a hazard that has already
      // been closed by the very step that ran before this one.
      console.error(
        isLastStep
          ? `[e2e cleanup] ${step.script} did not complete, so some throwaway accounts are still in ` +
              "the project. No recording was orphaned: the media sweep above finished first, which " +
              "is the only ordering that could have caused one. Fix the problem above and re-run " +
              "pnpm test:e2e:cleanup:all."
          : `[e2e cleanup] ${step.script} did not complete, so the remaining steps are skipped. ` +
              "Deleting a throwaway account now would strip created_by from any row whose object is " +
              "still in R2, and nothing could find those objects afterwards. Fix the problem above " +
              "and re-run pnpm test:e2e:cleanup:all.",
      );
      process.exitCode = 1;
      return;
    }
  }

  console.log("[e2e cleanup] Done.");
}

main();

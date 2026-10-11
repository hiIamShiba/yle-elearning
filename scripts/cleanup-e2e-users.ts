/**
 * Deletes auth users created by the E2E suite.
 *
 *   pnpm test:e2e:cleanup:all
 *
 * The auth tests create throwaway accounts on every run. Without this they accumulate
 * in the project indefinitely. Deleting the auth user cascades to its profile row.
 *
 * **Not an entry point, and that is the point.** `media_assets.created_by` is `on delete set null`,
 * so deleting an account does not delete the media rows it created -- it deletes the only thing
 * that made them findable. This script is therefore only ever run by `scripts/cleanup-e2e-all.ts`,
 * after that script has swept the media, and nothing in this repository offers a way to run it on
 * its own: `pnpm test:e2e:cleanup` and `pnpm test:e2e:cleanup:all` are the same runner. Run it
 * directly only to debug this file; the orphan it can cause is not recoverable.
 *
 * Only addresses matching E2E_EMAIL_PREFIX (default `e2e-`) are removed. That prefix is the
 * whole safety argument, so it is validated before anything is deleted -- see
 * `resolveE2eEmailPrefix`. An earlier version of this header claimed a real account "can never
 * be caught by a mistyped prefix", which was false for the one mistyping that mattered: an empty
 * `E2E_EMAIL_PREFIX=` matches every address in the project.
 */

import { createClient } from "@supabase/supabase-js";

const PAGE_SIZE = 1000;

/**
 * The fewest characters a prefix may have and still be a deliberate choice.
 *
 * Four is the project's own default (`e2e-`) plus one, and the reasoning is that anything shorter
 * is not a namespace an operator picked but a namespace that got truncated on its way into the
 * environment. Identical to the constant in `scripts/cleanup-media.ts`, which is a duplicate rather
 * than a shared import because Node cannot resolve the `@/*` alias that would reach `src/`.
 */
const MIN_PREFIX_LENGTH = 4;

/**
 * The prefix used when the environment says nothing at all.
 *
 * A named constant rather than an inline literal so the "was it set?" branch below reads as the
 * decision it is: this value applies only to an absent variable, never to an invalid one. Mirrors
 * the identically-named constant in `scripts/cleanup-media.ts`.
 */
const DEFAULT_E2E_EMAIL_PREFIX = "e2e-";

/**
 * Resolves the prefix, or refuses to run.
 *
 * The dangerous case is specifically the **empty** string rather than a wrong one.
 * `"anything".startsWith("")` is `true` for every address in the project, so
 * `E2E_EMAIL_PREFIX=` -- an ordinary slip in an env file, and one that `??` does not catch because
 * it is a set-but-empty value rather than an absent one -- would delete every auth user here. That
 * cascades to `profiles`, `enrollments` and `attempts`, so the loss is recoverable by recreating
 * the accounts, but not by this script. The same guard is in `scripts/cleanup-media.ts`, where the
 * same input would also delete objects from a private R2 bucket, which is not recoverable at all.
 *
 * So neither `??` nor `|| "e2e-"` below: `??` passes the empty string through (the defect), and
 * `||` swallows it into the default (worse, because a typo then changes what the script searches
 * for without saying so). Only an absent variable may pick the default.
 *
 * The two shape rules are one idea -- a prefix is compared with `startsWith` against a whole
 * address, so what makes it safe is ending on a separator, which forces the match to stop at a
 * token boundary (`e2e-` cannot catch `e2exam@example.com`). The length floor is the same accident
 * one step removed: a truncated namespace, which the separator rule alone would accept as `adm-`.
 */
function resolveE2eEmailPrefix(): string {
  // Unset and set-to-nothing are different facts, so they are read differently. Only an absent
  // variable may pick the default; a present one must be usable.
  const configured = process.env.E2E_EMAIL_PREFIX;
  const prefix = configured === undefined ? DEFAULT_E2E_EMAIL_PREFIX : configured.trim();

  if (prefix.length < MIN_PREFIX_LENGTH || !/[-_.+]$/.test(prefix)) {
    throw new Error(
      "E2E_EMAIL_PREFIX is not safe to select test accounts with. It must be at least " +
        `${MIN_PREFIX_LENGTH} characters and end with -, _, . or +, so it can only match the ` +
        "start of a throwaway address and never an existing one. Refusing to clean up: a prefix " +
        "that is empty or truncated matches every user in the project. Leave it unset to use " +
        "the default (e2e-).",
    );
  }

  return prefix;
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set.`);
  return value;
}

async function main() {
  // First statement in the function, before any client exists and therefore before any user is
  // deleted.
  const prefix = resolveE2eEmailPrefix();

  const url = required("NEXT_PUBLIC_SUPABASE_URL");
  const serviceKey = required("SUPABASE_SERVICE_ROLE_KEY");

  const supabase = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  console.log(`Looking for users matching "${prefix}*"`);

  // Walk the paginated list rather than the first page, or a long history leaves
  // stragglers behind and the next run keeps growing.
  let page = 1;
  const doomed: string[] = [];

  for (;;) {
    const { data, error } = await supabase.auth.admin.listUsers({
      page,
      perPage: PAGE_SIZE,
    });
    if (error) throw error;

    for (const user of data.users) {
      if (user.email?.startsWith(prefix)) {
        doomed.push(user.id);
      }
    }

    if (data.users.length < PAGE_SIZE) break;
    page += 1;
  }

  if (doomed.length === 0) {
    console.log("Nothing to clean up.");
    return;
  }

  console.log(`Deleting ${doomed.length} user(s)...`);

  // deleteUser removes the auth row; the profiles FK cascades.
  let failed = 0;
  for (const id of doomed) {
    const { error } = await supabase.auth.admin.deleteUser(id);
    if (error) {
      failed += 1;
      console.warn(`  ${id}: ${error.message}`);
    }
  }

  const removed = doomed.length - failed;
  console.log(`Removed ${removed} user(s)${failed ? `, ${failed} failed` : ""}.`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});

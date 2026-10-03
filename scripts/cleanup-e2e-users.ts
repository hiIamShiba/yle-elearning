/**
 * Deletes auth users created by the E2E suite.
 *
 *   pnpm test:e2e:cleanup
 *
 * The auth tests create throwaway accounts on every run. Without this they accumulate
 * in the project indefinitely. Deleting the auth user cascades to its profile row.
 *
 * Only addresses matching E2E_EMAIL_PREFIX (default `e2e-`) are removed, so a real
 * account can never be caught by a mistyped prefix.
 */

import { createClient } from "@supabase/supabase-js";

const PREFIX = process.env.E2E_EMAIL_PREFIX ?? "e2e-";
const PAGE_SIZE = 1000;

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set.`);
  return value;
}

async function main() {
  const url = required("NEXT_PUBLIC_SUPABASE_URL");
  const serviceKey = required("SUPABASE_SERVICE_ROLE_KEY");

  const supabase = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  console.log(`Looking for users matching "${PREFIX}*"`);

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
      if (user.email?.startsWith(PREFIX)) {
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

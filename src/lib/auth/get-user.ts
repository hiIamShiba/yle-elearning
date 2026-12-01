import type { User } from "@supabase/supabase-js";
import { cache } from "react";

import { getSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Resolves the current session user from the request cookies.
 *
 * Deliberately takes no arguments. Identity is never supplied by the caller, so a
 * client-provided user id cannot reach an ownership check. See AGENTS.md section 4.
 *
 * Uses `auth.getUser()` rather than `auth.getSession()`: the latter only decodes
 * the cookie, which is client-supplied data, while `getUser()` revalidates the
 * token with the auth server.
 */
export const getUser = cache(async (): Promise<User | null> => {
  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();

  if (error) {
    return null;
  }

  return data.user ?? null;
});

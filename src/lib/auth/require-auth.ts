import { redirect } from "next/navigation";
import type { User } from "@supabase/supabase-js";

import { getUser } from "@/lib/auth/get-user";

export const LOGIN_PATH = "/login";

/**
 * Requires a signed-in user, redirecting to the login page otherwise.
 *
 * `returnTo` is passed by server code, never straight from a query parameter. Whatever
 * consumes `?next=` on the login page must validate it against a same-origin path
 * before redirecting, or it becomes an open redirect.
 */
export async function requireAuth(returnTo?: string): Promise<User> {
  const user = await getUser();

  if (!user) {
    const target = returnTo
      ? `${LOGIN_PATH}?next=${encodeURIComponent(returnTo)}`
      : LOGIN_PATH;
    redirect(target);
  }

  return user;
}

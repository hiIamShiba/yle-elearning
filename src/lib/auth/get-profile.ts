import { getUser } from "@/lib/auth/get-user";
import { cache } from "react";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import type { Database } from "@/lib/supabase/database.types";

/**
 * A row from `public.profiles`.
 *
 * `role` is `string` here because the column is `text` + CHECK, not an enum. It is
 * validated at the point of use by `requireRole`; treat the raw string as untrusted
 * until then.
 */
export type Profile = Database["public"]["Tables"]["profiles"]["Row"];

const PROFILE_COLUMNS = "id, role, display_name, created_at, updated_at";

/**
 * Loads the profile for the current session user.
 *
 * Returns null when signed out, or when an auth user has no profile row yet. The
 * `on_auth_user_created` trigger creates one at signup, so a null profile means the
 * signup predates the trigger or the row was removed -- not that the user is anonymous.
 */
export const getProfile = cache(async (): Promise<Profile | null> => {
  const user = await getUser();

  if (!user) {
    return null;
  }

  const supabase = await getSupabaseServerClient();
  const { data, error } = await supabase
    .from("profiles")
    .select(PROFILE_COLUMNS)
    .eq("id", user.id)
    .maybeSingle();

  if (error) {
    return null;
  }

  return data;
});

import { redirect } from "next/navigation";
import { z } from "zod";

import { getProfile, type Profile } from "@/lib/auth/get-profile";
import { LOGIN_PATH } from "@/lib/auth/require-auth";
import type { Role } from "@/types/common";

export const FORBIDDEN_PATH = "/forbidden";

/**
 * Validates the `role` column before treating it as a Role.
 *
 * The database constrains the column with a CHECK, so an unexpected value should be
 * impossible. Parsing it anyway means a schema or seed mistake fails closed -- the
 * request is denied -- instead of silently widening access via a cast.
 */
const roleSchema = z.enum(["student", "teacher", "admin"]);

/**
 * Requires a profile whose role is one of `allowed`.
 *
 * Signed out redirects to the login page; signed in with the wrong role redirects to
 * the forbidden path. Both cases return the same shape to the caller, so a protected
 * route never has to handle a partially-authorized state.
 */
export async function requireRole(...allowed: Role[]): Promise<Profile> {
  const profile = await getProfile();

  if (!profile) {
    redirect(LOGIN_PATH);
  }

  const parsed = roleSchema.safeParse(profile.role);

  if (!parsed.success || !allowed.includes(parsed.data)) {
    redirect(FORBIDDEN_PATH);
  }

  return profile;
}

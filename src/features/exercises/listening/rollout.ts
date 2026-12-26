import { isSlugEnabledByAllowlist } from "@/features/exercises/test-runner/slug-rollout";
import { getServerEnv } from "@/lib/env";

/**
 * Controls which B1 Listening paper slugs start new attempts in the digital flow.
 * Server-only (calls `getServerEnv()` which throws in browser contexts).
 * Default-closed: unset, empty, "none", or "false" disables new digital starts
 * until audited slugs are explicitly listed (comma-separated) or "*" is set.
 * Active digital attempts keep resuming in the digital workspace on rollback.
 */
export function isDigitalListeningEnabled(slug: string): boolean {
  return isSlugEnabledByAllowlist(getServerEnv().DIGITAL_LISTENING_SLUGS, slug);
}

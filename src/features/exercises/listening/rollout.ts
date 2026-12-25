import "server-only";

import { getServerEnv } from "@/lib/env";

/**
 * Controls which B1 Listening paper slugs start new attempts in the digital flow.
 * Unset or "*" enables all eligible papers; "none" / "false" disables new digital
 * starts for rollback while active attempts keep resuming in the digital workspace.
 */
export function isDigitalListeningEnabled(slug: string): boolean {
  const raw = getServerEnv().DIGITAL_LISTENING_SLUGS?.trim();
  if (!raw || raw === "*") return true;
  if (raw.toLowerCase() === "none" || raw.toLowerCase() === "false") return false;
  return raw
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .includes(slug);
}

/**
 * Default-closed slug allowlist check shared by digital Reading and Listening rollout.
 * Unset, empty, "none", or "false" disables new digital starts. A comma-separated
 * list enables those slugs, and "*" enables every validated paper.
 */
export function isSlugEnabledByAllowlist(raw: string | undefined, slug: string): boolean {
  const normalized = raw?.trim();
  if (!normalized) return false;
  if (normalized.toLowerCase() === "none" || normalized.toLowerCase() === "false") return false;
  if (normalized === "*") return true;
  return normalized
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .includes(slug);
}

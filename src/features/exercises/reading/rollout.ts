import type { StructuredExercisePayload } from "@/features/exercises/contracts/types";
import { classifyDigitalReading } from "@/features/exercises/reading/digital-paper";
import { isSlugEnabledByAllowlist } from "@/features/exercises/test-runner/slug-rollout";
import { getServerEnv } from "@/lib/env";

/**
 * Controls which B1 Reading paper slugs start new attempts in the digital flow.
 * Server-only (calls `getServerEnv()` which throws in browser contexts).
 * Default-closed: unset, empty, "none", or "false" disables new digital starts
 * until slugs are explicitly listed (comma-separated) or "*" is set.
 * Active digital attempts keep resuming in the digital workspace on rollback.
 */
export function isDigitalReadingEnabled(slug: string): boolean {
  return isSlugEnabledByAllowlist(getServerEnv().DIGITAL_READING_SLUGS, slug);
}

/** Rollout controls new starts. Resumes use the stored mode and validate the layout. */
export function resolveReadingRollout(exercise: StructuredExercisePayload) {
  const layout = classifyDigitalReading(exercise);
  const startMode = layout === "digital" && !isDigitalReadingEnabled(exercise.slug) ? "generic" : layout;
  return { layout, startMode };
}

import type { StructuredExercisePayload } from "@/features/exercises/contracts/types";
import { classifyDigitalReading } from "@/features/exercises/reading/digital-paper";
import { getServerEnv } from "@/lib/env";

function isDigitalReadingEnabled(slug: string): boolean {
  const mode = getServerEnv().DIGITAL_READING;
  return mode === "all" ||
    (mode === "pilot" && (slug === "reading-test-01" || slug === "reading-test-05"));
}

/** Rollout controls new starts. Resumes use the stored mode and validate the layout. */
export function resolveReadingRollout(exercise: StructuredExercisePayload) {
  const layout = classifyDigitalReading(exercise);
  const startMode = layout === "digital" && !isDigitalReadingEnabled(exercise.slug) ? "generic" : layout;
  return { layout, startMode };
}

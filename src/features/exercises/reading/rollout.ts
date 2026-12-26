import { getServerEnv } from "@/lib/env";

/** Only consulted for new starts. Resumes use the mode stored on the attempt. */
export function isDigitalReadingEnabled(slug: string): boolean {
  const mode = getServerEnv().DIGITAL_READING;
  return mode === "all" ||
    (mode === "pilot" && (slug === "reading-test-01" || slug === "reading-test-05"));
}

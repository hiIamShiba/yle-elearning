export const MIN_TEST_DURATION_MINUTES = 1;
export const MAX_TEST_DURATION_MINUTES = 180;
export const URL_RENEWAL_BUFFER_MS = 60_000;

export function resolveMaxDurationMinutes(settings: Record<string, unknown>): number {
  const configured = settings.maxDurationMinutes;
  if (typeof configured === "number" && Number.isInteger(configured)) {
    return Math.max(MIN_TEST_DURATION_MINUTES, Math.min(MAX_TEST_DURATION_MINUTES, configured));
  }
  return MAX_TEST_DURATION_MINUTES;
}

export function resolveDefaultDurationMinutes(
  exerciseType: "reading_test" | "listening_test",
  settings: Record<string, unknown>,
): number {
  const maxAllowed = resolveMaxDurationMinutes(settings);
  const configured = settings.defaultDurationMinutes;
  if (typeof configured === "number" && Number.isInteger(configured)) {
    return Math.max(MIN_TEST_DURATION_MINUTES, Math.min(maxAllowed, configured));
  }
  const fallback = exerciseType === "reading_test" ? 45 : 30;
  return Math.min(fallback, maxAllowed);
}

export type DurationValidationResult =
  | { ok: true; durationMinutes: number }
  | { ok: false; error: string };

export function validateTestDurationMinutes(
  raw: unknown,
  maxAllowed = MAX_TEST_DURATION_MINUTES,
): DurationValidationResult {
  const boundedMax = Math.max(MIN_TEST_DURATION_MINUTES, Math.min(MAX_TEST_DURATION_MINUTES, maxAllowed));
  if (typeof raw !== "number" || !Number.isFinite(raw) || !Number.isInteger(raw)) {
    return { ok: false, error: "Enter a whole number of minutes." };
  }
  if (raw < MIN_TEST_DURATION_MINUTES || raw > boundedMax) {
    return {
      ok: false,
      error: `Duration must be between ${MIN_TEST_DURATION_MINUTES} and ${boundedMax} minutes.`,
    };
  }
  return { ok: true, durationMinutes: raw };
}

export function formatRemainingTime(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (value: number) => String(value).padStart(2, "0");
  if (hours > 0) {
    return `${hours}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(minutes)}:${pad(seconds)}`;
}

export type TimerMilestone = "five_minutes" | "one_minute" | "expired";

/**
 * Only announces discrete milestones (5m, 1m, expired) so screen readers never speak every second.
 */
export function resolveTimerMilestoneAnnouncement(remainingSeconds: number): {
  milestone: TimerMilestone;
  message: string;
} | null {
  if (remainingSeconds <= 0) {
    return { milestone: "expired", message: "Time is up. Submitting your saved answers." };
  }
  if (remainingSeconds <= 60) {
    return { milestone: "one_minute", message: "1 minute remaining." };
  }
  if (remainingSeconds <= 300) {
    return { milestone: "five_minutes", message: "5 minutes remaining." };
  }
  return null;
}

/**
 * Computes `serverNow - clientNow` so client timer ticks stay aligned with
 * server deadlines even when the device clock is skewed.
 */
export function computeServerClockOffsetMs(serverNowIso: string, clientNowMs: number): number {
  const parsed = Date.parse(serverNowIso);
  return Number.isFinite(parsed) ? parsed - clientNowMs : 0;
}

/** Applies a previously computed server-clock offset to a client timestamp. */
export function computeAdjustedNowMs(clientNowMs: number, clockOffsetMs: number): number {
  return clientNowMs + clockOffsetMs;
}

import type {
  BuildListeningPaperResult,
  ListeningPaperModel,
} from "@/features/exercises/listening/types";
import type {
  ActiveTimedAttempt,
  TimedTestInitialState,
} from "@/features/exercises/test-runner/types";

export type ListeningRunnerRoute =
  | { kind: "legacy" }
  | { kind: "missing_audio"; message: string }
  | { kind: "digital"; model: ListeningPaperModel; initialAttempt: ActiveTimedAttempt | null };

/**
 * Pure routing decision for `listening_test` exercises.
 * - Expired finalized attempts and active legacy attempts ALWAYS keep the legacy runner.
 * - Active digital attempts always resume in the digital workspace (even during rollback).
 * - New attempts enter the digital workspace only when explicitly enabled by rollout config.
 */
export function selectListeningRunnerBranch(args: {
  initialState: TimedTestInitialState;
  enabled: boolean;
  built: BuildListeningPaperResult;
}): ListeningRunnerRoute {
  const { initialState, enabled, built } = args;

  if (initialState.status === "expired_finalized") {
    return { kind: "legacy" };
  }

  const hasActiveDigital =
    initialState.status === "active" && initialState.attempt.digitalListening === true;
  const hasActiveLegacy =
    initialState.status === "active" && initialState.attempt.digitalListening !== true;

  if (hasActiveLegacy) {
    return { kind: "legacy" };
  }

  if (hasActiveDigital || enabled) {
    if (!built.ok && built.reason === "missing_audio") {
      return {
        kind: "missing_audio",
        message:
          built.message ?? "Required audio recordings for this listening paper are unavailable.",
      };
    }
    if (built.ok) {
      return {
        kind: "digital",
        model: built.model,
        initialAttempt: hasActiveDigital ? initialState.attempt : null,
      };
    }
  }

  return { kind: "legacy" };
}

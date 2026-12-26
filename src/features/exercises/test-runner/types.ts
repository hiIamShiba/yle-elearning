import type { GradedStructuredItem } from "@/features/exercises/grading/grade-item";

export type SavedTestResponse = {
  optionId?: string;
  text?: string;
};

export type ActiveTimedAttempt = {
  attemptId: string;
  digitalReading?: boolean;
  expired?: boolean;
  startedAt: string;
  serverNow: string;
  expiresAt: string | null;
  durationMinutes: number | null;
  answers: Record<string, SavedTestResponse>;
};

export type FinalizedTimedTestResult = {
  ok: true;
  digitalReading?: boolean;
  attemptId: string;
  finalizationReason: "manual" | "expired";
  score: number;
  maxScore: number;
  answeredCount: number;
  unansweredCount: number;
  items: GradedStructuredItem[];
};

export type TimedTestInitialState =
  | { status: "setup"; notice?: string }
  | { status: "active"; attempt: ActiveTimedAttempt }
  | { status: "expired_finalized"; result: FinalizedTimedTestResult };

export type StartTimedTestResult =
  | { ok: true; state: TimedTestInitialState }
  | { ok: false; error: string; superseded?: boolean };

type TimedAnswerFailure =
  | { ok: false; conflict: true; superseded?: false; error: string; answers: Record<string, SavedTestResponse> }
  | { ok: false; superseded: true; conflict?: false; error: string }
  | { ok: false; conflict?: false; superseded?: false; error: string };

export type SaveTimedAnswersResult =
  | { ok: true; status: "saved"; savedAt: string }
  | { ok: true; status: "expired"; answers?: Record<string, SavedTestResponse> }
  | { ok: true; status: "already_finalized"; result: FinalizedTimedTestResult }
  | TimedAnswerFailure;

export type FinalizeTimedTestResult = FinalizedTimedTestResult | TimedAnswerFailure;

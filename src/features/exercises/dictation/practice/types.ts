import type { DictationExercisePayload } from "@/features/exercises/dictation/types";

export type PracticeFeedback = {
  exact: boolean;
  words: Array<{
    text: string;
    start: number;
    end: number;
    kind: "correct" | "extra" | "substituted";
  }>;
  gaps: Array<{ before: number }>;
  cue: string | null;
};

export type PracticeItemState = {
  itemId: string;
  draft: string;
  checkCount: number;
  feedback: PracticeFeedback | null;
  revealedAt: string | null;
  latestResponse: string | null;
  correctedAfterReplay: boolean;
  firstCheckedAt: string | null;
};

export type PracticeItem = DictationExercisePayload["items"][number] & PracticeItemState;

export type StudyLine = { itemId: string; text: string; speaker: string | null };

export type PracticeWorkspace = {
  exerciseId: string;
  exitHref: string;
  title: string;
  instructions: string | null;
  sessionId: string;
  activeTab: "transcript" | "dictation";
  activeItemId: string;
  transcriptOpenedAt: string | null;
  revision: number;
  reviewAttemptId: string | null;
  items: PracticeItem[];
  transcriptItems: DictationExercisePayload["items"];
};

export type PracticeResult = {
  attemptId: string;
  exerciseId: string;
  sessionId: string;
  reviewAttemptId: string | null;
  firstCheckMatches: number;
  laterCorrections: number;
  revealed: number;
  unresolved: number;
  total: number;
  transcriptOpenedAt: string | null;
  transcriptOpenedBeforeFirstCheck: boolean | null;
  finishedAt: string;
  items: Array<{
    itemId: string;
    position: number;
    outcome: "first-check-match" | "later-correction" | "revealed" | "unresolved";
    correctedAfterReplay: boolean;
  }>;
};

export type PracticeActionResult<Data> =
  | ({ ok: true } & Data)
  | { ok: false; error: string; code?: "conflict" | "unresolved" };

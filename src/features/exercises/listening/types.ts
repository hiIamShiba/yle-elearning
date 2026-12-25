import type { ResolvedMediaAsset } from "@/features/exercises/contracts/types";
import type { SavedTestResponse } from "@/features/exercises/test-runner/types";

export const LISTENING_PART_COUNTS = [7, 6, 6, 6] as const;
export const LISTENING_TOTAL_QUESTIONS = 25;

export type ListeningPhase = "waiting_play" | "playing" | "interrupted" | "locked";

export type ListeningTrack = {
  trackIndex: 0 | 1 | 2 | 3;
  partId: string;
  partKey: string;
  partTitle: string;
  mediaAssetId: string;
  url: string;
  expiresAt: string;
  durationMs: number | null;
};

export type ListeningChoiceOption = {
  id: string;
  label: string;
  text: string;
};

export type ListeningPictureOption = {
  id: string;
  label: string;
  alt: string;
  media: ResolvedMediaAsset | null;
  imageObjectKey: string | null;
};

export type ListeningPictureQuestion = {
  itemId: string;
  stableKey: string | null;
  questionNumber: number;
  stem: string;
  options: [ListeningPictureOption, ListeningPictureOption, ListeningPictureOption];
};

export type ListeningChoiceQuestion = {
  itemId: string;
  stableKey: string | null;
  questionNumber: number;
  stem: string;
  options: [ListeningChoiceOption, ListeningChoiceOption, ListeningChoiceOption];
};

export type ListeningGapQuestion = {
  itemId: string;
  stableKey: string | null;
  questionNumber: number;
  stem: string;
  maxWords: number | null;
};

export type ListeningNoteSegment =
  | { kind: "text"; text: string }
  | { kind: "gap"; questionNumber: number; itemId: string; maxWords: number | null };

export type ListeningNoteLine = {
  segments: ListeningNoteSegment[];
};

export type ListeningPartOneModel = {
  partKind: "picture_choice";
  partId: string;
  partKey: string;
  position: 1;
  title: string;
  questionRangeLabel: "Questions 1–7";
  instructions: string;
  items: ListeningPictureQuestion[];
};

export type ListeningPartTwoModel = {
  partKind: "text_choice";
  partId: string;
  partKey: string;
  position: 2;
  title: string;
  questionRangeLabel: "Questions 8–13";
  instructions: string;
  items: ListeningChoiceQuestion[];
};

export type ListeningPartThreeModel = {
  partKind: "note_completion";
  partId: string;
  partKey: string;
  position: 3;
  title: string;
  questionRangeLabel: "Questions 14–19";
  instructions: string;
  noteTitle: string | null;
  noteLines: ListeningNoteLine[];
  items: ListeningGapQuestion[];
};

export type ListeningPartFourModel = {
  partKind: "interview_choice";
  partId: string;
  partKey: string;
  position: 4;
  title: string;
  questionRangeLabel: "Questions 20–25";
  instructions: string;
  interviewIntro: string | null;
  items: ListeningChoiceQuestion[];
};

export type ListeningPartModel =
  | ListeningPartOneModel
  | ListeningPartTwoModel
  | ListeningPartThreeModel
  | ListeningPartFourModel;

export type ListeningPaperModel = {
  exerciseId: string;
  slug: string;
  title: string;
  totalQuestions: 25;
  parts: [
    ListeningPartOneModel,
    ListeningPartTwoModel,
    ListeningPartThreeModel,
    ListeningPartFourModel,
  ];
  tracks: [ListeningTrack, ListeningTrack, ListeningTrack, ListeningTrack];
  mediaSequence: string;
  itemOrder: string[];
};

export type ListeningCheckpoint = {
  attemptId: string;
  paperRevision: number;
  mediaSequence: string;
  checkpointRevision: number;
  phase: ListeningPhase;
  trackIndex: number;
  mediaAssetId: string;
  offsetMs: number;
  currentItemId: string | null;
  bookmarkedItemIds: string[];
  volume: number;
  activeOwnerId: string | null;
  lastAnswerRevision: number;
  lockedAt: string | null;
  updatedAt: string;
};

export type PartScoreSummary = {
  partId: string;
  partKey: string;
  position: number;
  title: string;
  correct: number;
  total: number;
};

export type ListeningClassification = "digital" | "generic" | "missing_audio" | "invalid";

export type BuildListeningPaperResult =
  | { ok: true; model: ListeningPaperModel }
  | { ok: false; reason: "generic" | "missing_audio" | "invalid"; message?: string };

export type ListeningLocalRecovery = {
  version: 1;
  userId: string;
  attemptId: string;
  paperRevision: number;
  mediaSequence: string;
  phase: ListeningPhase;
  trackIndex: number;
  mediaAssetId: string;
  offsetMs: number;
  currentItemId: string | null;
  bookmarkedItemIds: string[];
  volume: number;
  pendingAnswerRevision: number;
  pendingAnswers: Record<string, SavedTestResponse>;
  pendingLock: {
    trackIndex: 3;
    mediaAssetId: string;
    offsetMs: number;
    answerRevision: number;
    responses: Record<string, SavedTestResponse>;
    endedAt: string;
  } | null;
  updatedAt: string;
};

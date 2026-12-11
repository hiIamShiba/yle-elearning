import {
  isItemAnswered,
  type ReadingPaperModel,
} from "@/features/exercises/reading/presentation";
import type { SavedTestResponse } from "@/features/exercises/test-runner/types";

export type PendingReviewTarget = {
  partIndex: number;
  questionNumber: number;
};

export type ReadingViewState = {
  activePartIndex: number;
  startedParts: boolean[];
  cursors: number[];
  activeGapByPart: Record<number, number>;
  showingFinalReview: boolean;
  pendingReviewTarget?: PendingReviewTarget | null;
};

type ViewStoreEnvelope = {
  __readingView: Record<string, ReadingViewState>;
};

function isValidNumberArray(value: unknown, length: number): value is number[] {
  return (
    Array.isArray(value) &&
    value.length === length &&
    value.every((entry) => typeof entry === "number" && Number.isInteger(entry) && entry >= 0)
  );
}

function readEnvelope(): ViewStoreEnvelope | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.name;
    if (!raw || !raw.startsWith('{"__readingView":')) return null;
    const parsed = JSON.parse(raw) as Partial<ViewStoreEnvelope>;
    if (!parsed.__readingView || typeof parsed.__readingView !== "object") return null;
    return { __readingView: parsed.__readingView };
  } catch {
    return null;
  }
}

export function loadSavedReadingViewState(attemptId: string): ReadingViewState | null {
  try {
    const envelope = readEnvelope();
    const parsed = envelope?.__readingView[attemptId];
    if (!parsed) return null;
    if (
      typeof parsed.activePartIndex !== "number" ||
      !Number.isInteger(parsed.activePartIndex) ||
      parsed.activePartIndex < 0 ||
      parsed.activePartIndex > 5 ||
      !Array.isArray(parsed.startedParts) ||
      parsed.startedParts.length !== 6 ||
      !isValidNumberArray(parsed.cursors, 6)
    ) {
      return null;
    }
    const pendingTarget =
      parsed.pendingReviewTarget &&
      typeof parsed.pendingReviewTarget === "object" &&
      typeof parsed.pendingReviewTarget.partIndex === "number" &&
      typeof parsed.pendingReviewTarget.questionNumber === "number"
        ? {
            partIndex: parsed.pendingReviewTarget.partIndex,
            questionNumber: parsed.pendingReviewTarget.questionNumber,
          }
        : null;

    return {
      activePartIndex: parsed.activePartIndex,
      startedParts: parsed.startedParts.map(Boolean),
      cursors: parsed.cursors,
      activeGapByPart:
        parsed.activeGapByPart && typeof parsed.activeGapByPart === "object"
          ? parsed.activeGapByPart
          : {},
      showingFinalReview: Boolean(parsed.showingFinalReview),
      pendingReviewTarget: pendingTarget,
    };
  } catch {
    return null;
  }
}

export function saveReadingViewState(attemptId: string, state: ReadingViewState): void {
  if (typeof window === "undefined") return;
  try {
    const existing = readEnvelope()?.__readingView ?? {};
    const nextEntries = Object.entries({ ...existing, [attemptId]: state }).slice(-10);
    window.name = JSON.stringify({
      __readingView: Object.fromEntries(nextEntries),
    } satisfies ViewStoreEnvelope);
  } catch {
    // Ignore serialization errors when window.name is unavailable.
  }
}

export function resolveInitialReadingViewState(
  model: ReadingPaperModel,
  responses: Record<string, SavedTestResponse>,
  saved: ReadingViewState | null,
): ReadingViewState {
  const defaultPart4Gap = model.parts[3].items[0]?.questionNumber ?? 16;

  if (saved) {
    const normalizedCursors = model.parts.map((part, idx) => {
      const c = saved.cursors[idx] ?? 0;
      return Math.max(0, Math.min(part.items.length - 1, c));
    });
    const savedGap = saved.activeGapByPart[3];
    const validGap = model.parts[3].items.some((item) => item.questionNumber === savedGap)
      ? savedGap!
      : defaultPart4Gap;

    return {
      activePartIndex: Math.max(0, Math.min(5, saved.activePartIndex)),
      startedParts: saved.startedParts.map(Boolean),
      cursors: normalizedCursors,
      activeGapByPart: { 3: validGap },
      showingFinalReview: saved.showingFinalReview,
      pendingReviewTarget: saved.pendingReviewTarget ?? null,
    };
  }

  const anyAnswered = model.parts.some((part) =>
    part.items.some((item) => isItemAnswered(responses[item.itemId])),
  );

  if (!anyAnswered) {
    return {
      activePartIndex: 0,
      startedParts: Array(6).fill(false),
      cursors: Array(6).fill(0),
      activeGapByPart: { 3: defaultPart4Gap },
      showingFinalReview: false,
      pendingReviewTarget: null,
    };
  }

  const firstUnansweredIndexByPart = model.parts.map((part) =>
    part.items.findIndex((item) => !isItemAnswered(responses[item.itemId])),
  );
  const firstIncompletePartIndex = firstUnansweredIndexByPart.findIndex((idx) => idx !== -1);

  if (firstIncompletePartIndex === -1) {
    return {
      activePartIndex: 5,
      startedParts: Array(6).fill(true),
      cursors: Array(6).fill(0),
      activeGapByPart: { 3: defaultPart4Gap },
      showingFinalReview: true,
      pendingReviewTarget: null,
    };
  }

  const startedParts = model.parts.map(
    (part, idx) =>
      idx === firstIncompletePartIndex ||
      part.items.some((item) => isItemAnswered(responses[item.itemId])),
  );
  const cursors = firstUnansweredIndexByPart.map((idx) => (idx >= 0 ? idx : 0));
  const part4GapIdx = firstUnansweredIndexByPart[3] >= 0 ? firstUnansweredIndexByPart[3]! : 0;

  return {
    activePartIndex: firstIncompletePartIndex,
    startedParts,
    cursors,
    activeGapByPart: {
      3: model.parts[3].items[part4GapIdx]?.questionNumber ?? defaultPart4Gap,
    },
    showingFinalReview: false,
    pendingReviewTarget: null,
  };
}

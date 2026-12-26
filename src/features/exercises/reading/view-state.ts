import { z } from "zod";
import {
  isItemAnswered,
  type ReadingPaperModel,
} from "@/features/exercises/reading/presentation";
import type { SavedTestResponse } from "@/features/exercises/test-runner/types";

export const digitalViewSchema = z.object({
  version: z.literal(1),
  currentId: z.string(),
  lastByPart: z.record(z.string(), z.string()),
  bookmarks: z.array(z.string()),
});
export type DigitalReadingView = z.infer<typeof digitalViewSchema>;

const pendingReviewTargetSchema = z.object({
  partIndex: z.number().int().min(0).max(5),
  questionNumber: z.number().int().positive(),
});

const readingViewStateSchema = z.object({
  activePartIndex: z.number().int().min(0).max(5),
  startedParts: z.array(z.boolean()).length(6),
  cursors: z.array(z.number().int().min(0)).length(6),
  part4ActiveGap: z.number().int().positive(),
  showingFinalReview: z.boolean(),
  pendingReviewTarget: pendingReviewTargetSchema.nullable().optional(),
});

const viewStoreEnvelopeSchema = z.object({
  __readingView: z.record(z.string(), z.unknown()),
});

export type PendingReviewTarget = z.infer<typeof pendingReviewTargetSchema>;
export type ReadingViewState = z.infer<typeof readingViewStateSchema>;

function readEnvelope(): Record<string, unknown> | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.name;
    if (!raw || !raw.startsWith('{"__readingView":')) return null;
    const parsed = viewStoreEnvelopeSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data.__readingView : null;
  } catch {
    return null;
  }
}

export function loadSavedReadingViewState(attemptId: string): ReadingViewState | null {
  try {
    const envelope = readEnvelope();
    const rawEntry = envelope?.[attemptId];
    if (!rawEntry) return null;
    const parsed = readingViewStateSchema.safeParse(rawEntry);
    if (!parsed.success) return null;
    return {
      ...parsed.data,
      pendingReviewTarget: parsed.data.pendingReviewTarget ?? null,
    };
  } catch {
    return null;
  }
}

export function readReadingPosition(attemptId: string): unknown {
  return readEnvelope()?.[attemptId];
}

export function saveReadingViewState(attemptId: string, state: ReadingViewState | DigitalReadingView | null): void {
  if (typeof window === "undefined") return;
  try {
    const existing = readEnvelope() ?? {};
    delete existing[attemptId];
    if (state) existing[attemptId] = state;
    const nextEntries = Object.entries(existing).slice(-10);
    window.name = JSON.stringify({
      __readingView: Object.fromEntries(nextEntries),
    });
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
    const validGap = model.parts[3].items.some((item) => item.questionNumber === saved.part4ActiveGap)
      ? saved.part4ActiveGap
      : defaultPart4Gap;

    return {
      activePartIndex: Math.max(0, Math.min(5, saved.activePartIndex)),
      startedParts: saved.startedParts.map(Boolean),
      cursors: normalizedCursors,
      part4ActiveGap: validGap,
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
      part4ActiveGap: defaultPart4Gap,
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
      part4ActiveGap: defaultPart4Gap,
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
    part4ActiveGap: model.parts[3].items[part4GapIdx]?.questionNumber ?? defaultPart4Gap,
    showingFinalReview: false,
    pendingReviewTarget: null,
  };
}

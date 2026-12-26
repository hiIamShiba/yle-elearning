import type { SavedTestResponse } from "@/features/exercises/test-runner/types";

export type PaperNavPartInput = {
  partId: string;
  position: number;
  title?: string;
  items: readonly { itemId: string; questionNumber: number }[];
};

export type PaperNavQuestionState = {
  itemId: string;
  questionNumber: number;
  partId: string;
  current: boolean;
  answered: boolean;
  bookmarked: boolean;
};

export type PaperNavSection = {
  partId: string;
  position: number;
  title: string;
  active: boolean;
  answered: number;
  total: number;
  questions: PaperNavQuestionState[];
  target: PaperNavQuestionState;
};

export type PaperNavigation = {
  sections: PaperNavSection[];
  activeSection: PaperNavSection;
  previous: PaperNavQuestionState | null;
  current: PaperNavQuestionState;
  next: PaperNavQuestionState | null;
  totalAnswered: number;
  totalQuestions: number;
  unanswered: number;
};

export function buildPaperNavigation(
  parts: readonly PaperNavPartInput[],
  currentItemId: string,
  lastVisitedByPart: Readonly<Record<string, string>>,
  bookmarkedItemIds: readonly string[],
  responses: Readonly<Record<string, SavedTestResponse>>,
  isAnswered: (response: SavedTestResponse | undefined) => boolean,
): PaperNavigation {
  const bookmarkSet = new Set(bookmarkedItemIds);

  const sections: PaperNavSection[] = parts.map((part) => {
    const questions: PaperNavQuestionState[] = part.items.map((item) => ({
      itemId: item.itemId,
      questionNumber: item.questionNumber,
      partId: part.partId,
      current: item.itemId === currentItemId,
      answered: isAnswered(responses[item.itemId]),
      bookmarked: bookmarkSet.has(item.itemId),
    }));
    const currentInPart = questions.find((q) => q.current);
    const lastId = lastVisitedByPart[part.partId];
    const target = currentInPart ?? questions.find((q) => q.itemId === lastId) ?? questions[0]!;
    return {
      partId: part.partId,
      position: part.position,
      title: part.title ?? `Part ${part.position}`,
      active: Boolean(currentInPart),
      answered: questions.filter((q) => q.answered).length,
      total: questions.length,
      questions,
      target,
    };
  });

  const allQuestions = sections.flatMap((section) => section.questions);
  const currentIndex = Math.max(
    0,
    allQuestions.findIndex((q) => q.current),
  );
  const current = allQuestions[currentIndex]!;
  const activeSection = sections.find((s) => s.active) ?? sections[0]!;
  const totalAnswered = allQuestions.filter((q) => q.answered).length;
  const totalQuestions = allQuestions.length;

  return {
    sections,
    activeSection,
    previous: currentIndex > 0 ? allQuestions[currentIndex - 1]! : null,
    current,
    next: currentIndex < allQuestions.length - 1 ? allQuestions[currentIndex + 1]! : null,
    totalAnswered,
    totalQuestions,
    unanswered: totalQuestions - totalAnswered,
  };
}

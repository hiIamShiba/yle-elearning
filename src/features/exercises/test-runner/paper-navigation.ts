import type { SavedTestResponse } from "@/features/exercises/test-runner/types";

type PaperPart = {
  partId: string;
  position: number;
  items: readonly { itemId: string; questionNumber: number }[];
};

export function paperNavigation(
  parts: readonly PaperPart[],
  currentId: string,
  lastByPart: Record<string, string>,
  bookmarks: readonly string[],
  responses: Record<string, SavedTestResponse>,
  isAnswered: (response: SavedTestResponse | undefined) => boolean,
) {
  const sections = parts.map((part) => {
    const questions = part.items.map((item) => ({
      ...item,
      current: item.itemId === currentId,
      answered: isAnswered(responses[item.itemId]),
      bookmarked: bookmarks.includes(item.itemId),
    }));
    return {
      partId: part.partId,
      position: part.position,
      active: questions.some((question) => question.current),
      answered: questions.filter((question) => question.answered).length,
      questions,
      target: questions.find((question) => question.itemId === lastByPart[part.partId]) ?? questions[0]!,
    };
  });
  const questions = sections.flatMap((section) => section.questions);
  const index = questions.findIndex((question) => question.current);
  return {
    sections,
    previous: questions[index - 1],
    current: questions[index]!,
    next: questions[index + 1],
    unanswered: questions.filter((question) => !question.answered).length,
  };
}

export type PaperNavigation = ReturnType<typeof paperNavigation>;

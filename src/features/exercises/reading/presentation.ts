import type {
  StructuredExerciseItemPayload,
  StructuredExercisePartPayload,
  StructuredExercisePayload,
} from "@/features/exercises/contracts/types";
import {
  formatRangeLabel,
  hasB1SixPartStructure,
  hasExactOptionIdSequence,
  parseBankParagraphFallback,
  parsePassageGaps,
  resolveNoticeForItem,
  resolveQuestionNumber,
  splitBankOptionText,
  stripTrailingSentenceBank,
  toChoiceOptions,
} from "@/features/exercises/reading/parsing";
import type {
  ReadingBankOption,
  ReadingPaperModel,
  ReadingPart1Item,
  ReadingPart2Item,
  ReadingPart3Item,
  ReadingPart4Item,
  ReadingPart5Item,
  ReadingPart6Item,
} from "@/features/exercises/reading/types";
import type { SavedTestResponse } from "@/features/exercises/test-runner/types";

export type * from "@/features/exercises/reading/types";
export {
  inferNoticeStyle,
  parsePassageGaps,
  splitBankOptionText,
  stripTrailingSentenceBank,
} from "@/features/exercises/reading/parsing";
export {
  isB1ReadingPaperImport,
  validateReadingPaperPresentation,
} from "@/features/exercises/reading/validate-paper";

export function isB1ReadingPaperPayload(payload: StructuredExercisePayload): boolean {
  return hasB1SixPartStructure({
    exerciseType: payload.exerciseType,
    settings: payload.settings,
    parts: payload.parts,
    items: payload.items,
    isItemInPart: (item, part) => item.partId === part.id,
  });
}

/** Matches `public.is_unique_option_reading_part` so generic matching parts enforce the same rule client-side. */
export function isUniqueOptionReadingPart(
  payload: StructuredExercisePayload,
  part: StructuredExercisePartPayload,
): boolean {
  if (payload.exerciseType !== "reading_test") return false;
  if (part.metadata?.uniqueOptions === false) return false;
  if (part.metadata?.uniqueOptions === true) return true;
  if (payload.settings.readingLayout === "generic") return false;
  if (part.position !== 2 && part.position !== 4) return false;

  const hasMatchingInPart = payload.items.some(
    (item) => item.partId === part.id && item.content.kind === "matching",
  );
  if (!hasMatchingInPart) return false;

  if (payload.settings.readingLayout === "b1_six_part") return true;
  return isB1ReadingPaperPayload(payload);
}

export function buildReadingPaperModel(payload: StructuredExercisePayload): ReadingPaperModel | null {
  if (!isB1ReadingPaperPayload(payload)) {
    return null;
  }

  const orderedParts = [...payload.parts].sort((a, b) => a.position - b.position);
  const itemsByPart = new Map<string, StructuredExerciseItemPayload[]>();
  for (const item of [...payload.items].sort((a, b) => a.position - b.position)) {
    if (!item.partId) continue;
    const existing = itemsByPart.get(item.partId) ?? [];
    existing.push(item);
    itemsByPart.set(item.partId, existing);
  }

  const getPart = (pos: number): StructuredExercisePartPayload | undefined =>
    orderedParts.find((part) => part.position === pos);

  const p1 = getPart(1);
  const p2 = getPart(2);
  const p3 = getPart(3);
  const p4 = getPart(4);
  const p5 = getPart(5);
  const p6 = getPart(6);
  if (!p1 || !p2 || !p3 || !p4 || !p5 || !p6) return null;

  // Part 1: Notices & short messages
  if (p1.stimulus.kind !== "notices") return null;
  const p1RawItems = itemsByPart.get(p1.id) ?? [];
  if (!p1RawItems.length) return null;
  const p1Items: ReadingPart1Item[] = [];
  for (const [idx, item] of p1RawItems.entries()) {
    if (item.content.kind !== "single_choice" || item.content.options.length !== 3) return null;
    const qNum = resolveQuestionNumber(item.sourceRef, item.position);
    const notice = resolveNoticeForItem(p1.stimulus.cards, qNum, idx);
    if (!notice) return null;
    p1Items.push({
      itemId: item.id,
      questionNumber: qNum,
      stem: item.content.stem,
      notice,
      options: toChoiceOptions(item.content.options),
    });
  }

  // Part 2: Matching people to descriptions
  if (p2.stimulus.kind !== "option_bank" || p2.stimulus.options.length < 2) return null;
  const p2RawItems = itemsByPart.get(p2.id) ?? [];
  if (!p2RawItems.length) return null;
  const p2Bank: ReadingBankOption[] = p2.stimulus.options.map((option) => {
    const { title, description } = splitBankOptionText(option.label, option.text);
    return {
      id: option.id,
      label: option.label,
      title,
      description,
      fullText: option.text,
    };
  });
  const p2BankIds = p2Bank.map((option) => option.id);
  if (new Set(p2BankIds).size !== p2BankIds.length) return null;
  const p2Items: ReadingPart2Item[] = [];
  for (const item of p2RawItems) {
    if (item.content.kind !== "matching") return null;
    if (
      item.content.options &&
      !hasExactOptionIdSequence(
        item.content.options.map((option) => option.id),
        p2BankIds,
      )
    ) {
      return null;
    }
    p2Items.push({
      itemId: item.id,
      questionNumber: resolveQuestionNumber(item.sourceRef, item.position),
      stem: item.content.stem,
    });
  }

  // Part 3: Reading comprehension
  if (p3.stimulus.kind !== "passage") return null;
  const p3RawItems = itemsByPart.get(p3.id) ?? [];
  if (!p3RawItems.length) return null;
  const p3Items: ReadingPart3Item[] = [];
  for (const item of p3RawItems) {
    if (item.content.kind !== "single_choice" || item.content.options.length < 2) return null;
    p3Items.push({
      itemId: item.id,
      questionNumber: resolveQuestionNumber(item.sourceRef, item.position),
      stem: item.content.stem,
      options: toChoiceOptions(item.content.options),
    });
  }

  // Part 4: Missing sentences
  if (p4.stimulus.kind !== "passage") return null;
  const p4RawItems = itemsByPart.get(p4.id) ?? [];
  if (!p4RawItems.length) return null;
  const { passageParagraphs: p4PassageParas, strippedBankParagraph } = stripTrailingSentenceBank(
    p4.stimulus.paragraphs,
  );
  const firstP4Item = p4RawItems[0]!;
  let p4Bank: ReadingBankOption[] = [];
  if (firstP4Item.content.kind === "matching" && firstP4Item.content.options?.length) {
    p4Bank = firstP4Item.content.options.map((option) => ({
      id: option.id,
      label: option.label,
      title: `Sentence ${option.label}`,
      description: option.text ?? "",
      fullText: option.text ?? "",
    }));
  } else if (strippedBankParagraph) {
    p4Bank = parseBankParagraphFallback(strippedBankParagraph);
  }
  if (!p4Bank.length) return null;

  const p4BankIds = p4Bank.map((option) => option.id);
  if (new Set(p4BankIds).size !== p4BankIds.length) return null;

  const p4Items: ReadingPart4Item[] = [];
  const p4IdByNum = new Map<number, string>();
  for (const item of p4RawItems) {
    if (item.content.kind !== "matching") return null;
    if (
      item.content.options &&
      !hasExactOptionIdSequence(
        item.content.options.map((option) => option.id),
        p4BankIds,
      )
    ) {
      return null;
    }
    const qNum = resolveQuestionNumber(item.sourceRef, item.position);
    if (p4IdByNum.has(qNum)) return null;
    p4IdByNum.set(qNum, item.id);
    p4Items.push({
      itemId: item.id,
      questionNumber: qNum,
      stem: item.content.stem,
    });
  }
  const p4Parsed = parsePassageGaps(p4PassageParas, p4IdByNum);
  if (
    p4Parsed.missingNumbers.length > 0 ||
    p4Parsed.duplicateNumbers.length > 0 ||
    p4Parsed.unknownNumbers.length > 0
  ) {
    return null;
  }

  // Part 5: Multiple-choice cloze
  if (p5.stimulus.kind !== "passage") return null;
  const p5RawItems = itemsByPart.get(p5.id) ?? [];
  if (!p5RawItems.length) return null;
  const p5Items: ReadingPart5Item[] = [];
  const p5IdByNum = new Map<number, string>();
  for (const item of p5RawItems) {
    if (item.content.kind !== "single_choice" || item.content.options.length < 2) return null;
    const qNum = resolveQuestionNumber(item.sourceRef, item.position);
    if (p5IdByNum.has(qNum)) return null;
    p5IdByNum.set(qNum, item.id);
    p5Items.push({
      itemId: item.id,
      questionNumber: qNum,
      stem: item.content.stem,
      options: toChoiceOptions(item.content.options),
    });
  }
  const p5Parsed = parsePassageGaps(p5.stimulus.paragraphs, p5IdByNum);
  if (
    p5Parsed.missingNumbers.length > 0 ||
    p5Parsed.duplicateNumbers.length > 0 ||
    p5Parsed.unknownNumbers.length > 0
  ) {
    return null;
  }

  // Part 6: Open cloze
  if (p6.stimulus.kind !== "passage") return null;
  const p6RawItems = itemsByPart.get(p6.id) ?? [];
  if (!p6RawItems.length) return null;
  const p6Items: ReadingPart6Item[] = [];
  const p6IdByNum = new Map<number, string>();
  for (const item of p6RawItems) {
    if (item.content.kind !== "short_text") return null;
    const qNum = resolveQuestionNumber(item.sourceRef, item.position);
    if (p6IdByNum.has(qNum)) return null;
    p6IdByNum.set(qNum, item.id);
    p6Items.push({
      itemId: item.id,
      questionNumber: qNum,
      stem: item.content.stem,
      maxWords: item.content.maxWords ?? 1,
      placeholder: item.content.placeholder ?? "One word",
    });
  }
  const p6Parsed = parsePassageGaps(p6.stimulus.paragraphs, p6IdByNum);
  if (
    p6Parsed.missingNumbers.length > 0 ||
    p6Parsed.duplicateNumbers.length > 0 ||
    p6Parsed.unknownNumbers.length > 0
  ) {
    return null;
  }

  const totalQuestions =
    p1Items.length +
    p2Items.length +
    p3Items.length +
    p4Items.length +
    p5Items.length +
    p6Items.length;

  return {
    exerciseId: payload.exerciseId,
    title: payload.title,
    totalQuestions,
    parts: [
      {
        partId: p1.id,
        partKey: p1.partKey,
        position: 1,
        role: "notices",
        shortTitle: "Notices and messages",
        title: p1.title,
        instructions:
          p1.instructions ??
          "Read each short text. Choose the one answer that matches its meaning.",
        questionRangeLabel: formatRangeLabel(p1Items.map((i) => i.questionNumber)),
        items: p1Items,
      },
      {
        partId: p2.id,
        partKey: p2.partKey,
        position: 2,
        role: "matching_people",
        shortTitle: "Matching people",
        title: p2.title,
        instructions:
          p2.instructions ??
          "Read each person's profile and choose the most suitable option A–H. Use each letter once.",
        questionRangeLabel: formatRangeLabel(p2Items.map((i) => i.questionNumber)),
        bankHeading: p2.stimulus.heading ?? "Descriptions",
        bank: p2Bank,
        items: p2Items,
      },
      {
        partId: p3.id,
        partKey: p3.partKey,
        position: 3,
        role: "comprehension",
        shortTitle: "Reading comprehension",
        title: p3.title,
        instructions:
          p3.instructions ??
          "Read the article and choose the correct answer A, B, C or D for each question.",
        questionRangeLabel: formatRangeLabel(p3Items.map((i) => i.questionNumber)),
        passageTitle: p3.stimulus.title ?? "Article",
        paragraphs: p3.stimulus.paragraphs,
        items: p3Items,
      },
      {
        partId: p4.id,
        partKey: p4.partKey,
        position: 4,
        role: "missing_sentences",
        shortTitle: "Missing sentences",
        title: p4.title,
        instructions:
          p4.instructions ??
          "Five sentences have been removed. Select a numbered gap, then choose a sentence A–H. Each letter can be used once.",
        questionRangeLabel: formatRangeLabel(p4Items.map((i) => i.questionNumber)),
        passageTitle: p4.stimulus.title ?? "Passage",
        paragraphs: p4Parsed.segmentsByParagraph,
        bank: p4Bank,
        items: p4Items,
      },
      {
        partId: p5.id,
        partKey: p5.partKey,
        position: 5,
        role: "mc_cloze",
        shortTitle: "Multiple-choice cloze",
        title: p5.title,
        instructions:
          p5.instructions ??
          "Read the text below and choose the correct word for each space.",
        questionRangeLabel: formatRangeLabel(p5Items.map((i) => i.questionNumber)),
        passageTitle: p5.stimulus.title ?? "Passage",
        paragraphs: p5Parsed.segmentsByParagraph,
        items: p5Items,
      },
      {
        partId: p6.id,
        partKey: p6.partKey,
        position: 6,
        role: "open_cloze",
        shortTitle: "Open cloze",
        title: p6.title,
        instructions:
          p6.instructions ?? "For each question, write the correct word. Write ONE word for each gap.",
        questionRangeLabel: formatRangeLabel(p6Items.map((i) => i.questionNumber)),
        passageTitle: p6.stimulus.title ?? "Passage",
        paragraphs: p6Parsed.segmentsByParagraph,
        items: p6Items,
      },
    ],
  };
}

export function isItemAnswered(response: SavedTestResponse | undefined): boolean {
  return Boolean(response?.optionId?.trim() || response?.text?.trim());
}

export function getOtherOptionOwner(
  optionId: string,
  currentItemId: string,
  items: ReadonlyArray<{ itemId: string; questionNumber: number }>,
  responses: Record<string, SavedTestResponse>,
): number | null {
  for (const item of items) {
    if (item.itemId === currentItemId) continue;
    if (responses[item.itemId]?.optionId?.trim() === optionId) {
      return item.questionNumber;
    }
  }
  return null;
}

export function hasMultiWordEntry(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  return trimmed.split(/\s+/).length > 1;
}

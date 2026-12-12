import type {
  StructuredExerciseImport,
  StructuredExerciseItemPayload,
  StructuredExercisePartPayload,
  StructuredExercisePayload,
} from "@/features/exercises/contracts/types";
import type { SavedTestResponse } from "@/features/exercises/test-runner/types";

export type ReadingPartRole =
  | "notices"
  | "matching_people"
  | "comprehension"
  | "missing_sentences"
  | "mc_cloze"
  | "open_cloze";

export type NoticeStyle = "message" | "email" | "poster" | "sign" | "notice";

export type ReadingNoticeCard = {
  id: string;
  label?: string;
  heading?: string;
  body: string;
  footer?: string;
  style: NoticeStyle;
};

export type ReadingChoiceOption = {
  id: string;
  label: string;
  text: string;
};

export type ReadingBankOption = {
  id: string;
  label: string;
  title: string;
  description: string;
  fullText: string;
};

export type PassageSegment =
  | { kind: "text"; text: string }
  | { kind: "gap"; questionNumber: number; itemId: string };

export type ReadingPart1Item = {
  itemId: string;
  questionNumber: number;
  stem: string;
  notice: ReadingNoticeCard;
  options: ReadingChoiceOption[];
};

export type ReadingPart2Item = {
  itemId: string;
  questionNumber: number;
  stem: string;
};

export type ReadingPart3Item = {
  itemId: string;
  questionNumber: number;
  stem: string;
  options: ReadingChoiceOption[];
};

export type ReadingPart4Item = {
  itemId: string;
  questionNumber: number;
  stem: string;
};

export type ReadingPart5Item = {
  itemId: string;
  questionNumber: number;
  stem: string;
  options: ReadingChoiceOption[];
};

export type ReadingPart6Item = {
  itemId: string;
  questionNumber: number;
  stem: string;
  maxWords: number;
  placeholder: string;
};

export type ReadingPart1Model = {
  partId: string;
  partKey: string;
  position: 1;
  role: "notices";
  shortTitle: string;
  title: string;
  instructions: string;
  questionRangeLabel: string;
  items: ReadingPart1Item[];
};

export type ReadingPart2Model = {
  partId: string;
  partKey: string;
  position: 2;
  role: "matching_people";
  shortTitle: string;
  title: string;
  instructions: string;
  questionRangeLabel: string;
  bankHeading: string;
  bank: ReadingBankOption[];
  items: ReadingPart2Item[];
};

export type ReadingPart3Model = {
  partId: string;
  partKey: string;
  position: 3;
  role: "comprehension";
  shortTitle: string;
  title: string;
  instructions: string;
  questionRangeLabel: string;
  passageTitle: string;
  paragraphs: string[];
  items: ReadingPart3Item[];
};

export type ReadingPart4Model = {
  partId: string;
  partKey: string;
  position: 4;
  role: "missing_sentences";
  shortTitle: string;
  title: string;
  instructions: string;
  questionRangeLabel: string;
  passageTitle: string;
  paragraphs: PassageSegment[][];
  bank: ReadingBankOption[];
  items: ReadingPart4Item[];
};

export type ReadingPart5Model = {
  partId: string;
  partKey: string;
  position: 5;
  role: "mc_cloze";
  shortTitle: string;
  title: string;
  instructions: string;
  questionRangeLabel: string;
  passageTitle: string;
  paragraphs: PassageSegment[][];
  items: ReadingPart5Item[];
};

export type ReadingPart6Model = {
  partId: string;
  partKey: string;
  position: 6;
  role: "open_cloze";
  shortTitle: string;
  title: string;
  instructions: string;
  questionRangeLabel: string;
  passageTitle: string;
  paragraphs: PassageSegment[][];
  items: ReadingPart6Item[];
};

export type ReadingPartModel =
  | ReadingPart1Model
  | ReadingPart2Model
  | ReadingPart3Model
  | ReadingPart4Model
  | ReadingPart5Model
  | ReadingPart6Model;

export type ReadingPaperModel = {
  exerciseId: string;
  title: string;
  totalQuestions: number;
  parts: [
    ReadingPart1Model,
    ReadingPart2Model,
    ReadingPart3Model,
    ReadingPart4Model,
    ReadingPart5Model,
    ReadingPart6Model,
  ];
};

const GAP_TOKEN_RE = /\[(\d+)\](?:\s*_{2,})?|\((\d+)\)\s*_{2,}/g;
const TRAILING_BANK_RE = /^Sentence bank\s*:/i;

function resolveQuestionNumber(
  sourceRef: { questionNumber?: string | number } | null | undefined,
  fallbackPosition: number,
): number {
  const raw = sourceRef?.questionNumber;
  if (typeof raw === "number" && Number.isInteger(raw) && raw > 0) return raw;
  if (typeof raw === "string") {
    const parsed = Number.parseInt(raw, 10);
    if (Number.isInteger(parsed) && parsed > 0) return parsed;
  }
  return fallbackPosition;
}

function formatRangeLabel(questionNumbers: number[]): string {
  if (!questionNumbers.length) return "";
  const first = questionNumbers[0]!;
  const last = questionNumbers[questionNumbers.length - 1]!;
  return first === last ? `Question ${first}` : `Questions ${first}–${last}`;
}

export function inferNoticeStyle(label?: string, heading?: string): NoticeStyle {
  const text = `${label ?? ""} ${heading ?? ""}`.toLowerCase();
  if (text.includes("email") || text.includes("new message")) return "email";
  if (text.includes("text message") || text.includes("note") || text.includes("from:")) return "message";
  if (text.includes("poster") || text.includes("advert")) return "poster";
  if (text.includes("sign") || text.includes("menu") || text.includes("warning")) return "sign";
  return "notice";
}

export function splitBankOptionText(label: string, rawText: string): { title: string; description: string } {
  const sepIndex = rawText.indexOf(" — ");
  if (sepIndex > 0) {
    return {
      title: rawText.slice(0, sepIndex).trim(),
      description: rawText.slice(sepIndex + 3).trim(),
    };
  }
  return {
    title: `Option ${label}`,
    description: rawText.trim(),
  };
}

export function stripTrailingSentenceBank(paragraphs: string[]): {
  passageParagraphs: string[];
  strippedBankParagraph: string | null;
} {
  if (paragraphs.length > 1 && TRAILING_BANK_RE.test(paragraphs[paragraphs.length - 1]!.trim())) {
    return {
      passageParagraphs: paragraphs.slice(0, -1),
      strippedBankParagraph: paragraphs[paragraphs.length - 1]!,
    };
  }
  return {
    passageParagraphs: paragraphs,
    strippedBankParagraph: null,
  };
}

function parseBankParagraphFallback(paragraph: string): ReadingBankOption[] {
  const lines = paragraph
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !TRAILING_BANK_RE.test(line));
  const options: ReadingBankOption[] = [];
  for (const line of lines) {
    const match = /^([A-H])[.)]\s+(.+)$/.exec(line);
    if (match) {
      const label = match[1]!;
      const text = match[2]!.trim();
      options.push({
        id: `opt-${label.toLowerCase()}`,
        label,
        title: `Sentence ${label}`,
        description: text,
        fullText: text,
      });
    }
  }
  return options;
}

export function parsePassageGaps(
  paragraphs: string[],
  itemIdByQuestionNumber: ReadonlyMap<number, string>,
): {
  segmentsByParagraph: PassageSegment[][];
  matchedNumbers: number[];
  unknownNumbers: number[];
  duplicateNumbers: number[];
  missingNumbers: number[];
} {
  const matchedNumbers: number[] = [];
  const unknownNumbers: number[] = [];
  const duplicateNumbers: number[] = [];
  const seenCounts = new Map<number, number>();

  const segmentsByParagraph = paragraphs.map((paragraph) => {
    const segments: PassageSegment[] = [];
    let lastIndex = 0;
    const regex = new RegExp(GAP_TOKEN_RE.source, "g");
    let match: RegExpExecArray | null;

    while ((match = regex.exec(paragraph)) !== null) {
      if (match.index > lastIndex) {
        segments.push({ kind: "text", text: paragraph.slice(lastIndex, match.index) });
      }
      const qNum = Number.parseInt(match[1] ?? match[2] ?? "", 10);
      const itemId = itemIdByQuestionNumber.get(qNum);
      if (!itemId) {
        unknownNumbers.push(qNum);
        segments.push({ kind: "text", text: match[0] });
      } else {
        const nextCount = (seenCounts.get(qNum) ?? 0) + 1;
        seenCounts.set(qNum, nextCount);
        if (nextCount === 1) {
          matchedNumbers.push(qNum);
        } else {
          duplicateNumbers.push(qNum);
        }
        segments.push({ kind: "gap", questionNumber: qNum, itemId });
      }
      lastIndex = match.index + match[0].length;
    }

    if (lastIndex < paragraph.length) {
      segments.push({ kind: "text", text: paragraph.slice(lastIndex) });
    }
    if (segments.length === 0) {
      segments.push({ kind: "text", text: paragraph });
    }
    return segments;
  });

  const missingNumbers = [...itemIdByQuestionNumber.keys()].filter((qNum) => !seenCounts.has(qNum));

  return {
    segmentsByParagraph,
    matchedNumbers,
    unknownNumbers,
    duplicateNumbers,
    missingNumbers,
  };
}

function resolveNoticeForItem(
  cards: Array<{ id: string; label?: string; heading?: string; body: string; footer?: string }>,
  questionNumber: number,
  indexInPart: number,
): ReadingNoticeCard | null {
  const qRegex = new RegExp(`\\bQuestion\\s+${questionNumber}\\b`, "i");
  const matched =
    cards.find((card) => card.id === `notice-${questionNumber}`) ??
    cards.find((card) => card.id === `notice-${indexInPart + 1}`) ??
    cards.find((card) => card.label && qRegex.test(card.label)) ??
    cards[indexInPart];

  if (!matched) return null;
  return {
    ...matched,
    style: inferNoticeStyle(matched.label, matched.heading),
  };
}

function toChoiceOptions(
  rawOptions: Array<{ id: string; label: string; text?: string }>,
): ReadingChoiceOption[] {
  return rawOptions.map((option) => ({
    id: option.id,
    label: option.label,
    text: option.text ?? "",
  }));
}

const B1_PART_KEYS = [
  "part-1-notices",
  "part-2-matching",
  "part-3-reading",
  "part-4-gapped-text",
  "part-5-mc-cloze",
  "part-6-open-cloze",
] as const;

function hasExactOptionIdSequence(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, idx) => id === b[idx]);
}

export function isB1ReadingPaperImport(input: StructuredExerciseImport): boolean {
  if (input.exerciseType !== "reading_test" || input.parts.length !== 6) return false;
  const layout = input.settings?.readingLayout;
  if (layout === "generic") return false;
  if (layout === "b1_six_part") return true;

  const byPos = new Map(input.parts.map((part) => [part.position, part]));
  const p1 = byPos.get(1);
  const p2 = byPos.get(2);
  const p3 = byPos.get(3);
  const p4 = byPos.get(4);
  const p5 = byPos.get(5);
  const p6 = byPos.get(6);
  if (!p1 || !p2 || !p3 || !p4 || !p5 || !p6) return false;

  if (
    [p1.partKey, p2.partKey, p3.partKey, p4.partKey, p5.partKey, p6.partKey].every(
      (key, idx) => key === B1_PART_KEYS[idx],
    )
  ) {
    return true;
  }

  const p6HasShortText = input.items.some(
    (item) => item.partKey === p6.partKey && item.content.kind === "short_text",
  );
  const p2HasMatching = input.items.some(
    (item) => item.partKey === p2.partKey && item.content.kind === "matching",
  );
  const p4HasMatching = input.items.some(
    (item) => item.partKey === p4.partKey && item.content.kind === "matching",
  );

  return (
    p1.stimulus.kind === "notices" &&
    p2.stimulus.kind === "option_bank" &&
    p2HasMatching &&
    p3.stimulus.kind === "passage" &&
    p4.stimulus.kind === "passage" &&
    p4HasMatching &&
    p5.stimulus.kind === "passage" &&
    p6.stimulus.kind === "passage" &&
    p6HasShortText
  );
}

export function isB1ReadingPaperPayload(payload: StructuredExercisePayload): boolean {
  if (payload.exerciseType !== "reading_test" || payload.parts.length !== 6) return false;
  const layout = payload.settings?.readingLayout;
  if (layout === "generic") return false;
  if (layout === "b1_six_part") return true;

  const byPos = new Map(payload.parts.map((part) => [part.position, part]));
  const p1 = byPos.get(1);
  const p2 = byPos.get(2);
  const p3 = byPos.get(3);
  const p4 = byPos.get(4);
  const p5 = byPos.get(5);
  const p6 = byPos.get(6);
  if (!p1 || !p2 || !p3 || !p4 || !p5 || !p6) return false;

  const p2HasMatching = payload.items.some(
    (item) => item.partId === p2.id && item.content.kind === "matching",
  );
  const p4HasMatching = payload.items.some(
    (item) => item.partId === p4.id && item.content.kind === "matching",
  );
  const p6HasShortText = payload.items.some(
    (item) => item.partId === p6.id && item.content.kind === "short_text",
  );

  return (
    p1.stimulus.kind === "notices" &&
    p2.stimulus.kind === "option_bank" &&
    p2HasMatching &&
    p3.stimulus.kind === "passage" &&
    p4.stimulus.kind === "passage" &&
    p4HasMatching &&
    p5.stimulus.kind === "passage" &&
    p6.stimulus.kind === "passage" &&
    p6HasShortText
  );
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

/**
 * Validates six-part B1 reading papers on import/validation so missing, repeated,
 * or unmatched gaps, unlinked notices, or inconsistent Part 2/4 banks are rejected early.
 */
export function validateReadingPaperPresentation(input: StructuredExerciseImport): string[] {
  if (!isB1ReadingPaperImport(input)) {
    return [];
  }

  const errors: string[] = [];
  const partByPos = new Map(input.parts.map((part) => [part.position, part]));
  const itemsByPartKey = new Map<string, StructuredExerciseImport["items"]>();
  for (const item of input.items) {
    const existing = itemsByPartKey.get(item.partKey) ?? [];
    existing.push(item);
    itemsByPartKey.set(item.partKey, existing);
  }

  // Each shared option can be selected only once, so keys must form a solvable assignment.
  for (const position of [2, 4]) {
    const part = partByPos.get(position);
    if (!part) continue;
    if (part.metadata?.uniqueOptions === false) {
      errors.push(`Reading Part ${position} requires unique options.`);
    }
    const owners = new Map<string, string>();
    for (const item of itemsByPartKey.get(part.partKey) ?? []) {
      const answer = item.answerKey?.answer;
      if (!answer || !("correctOptionId" in answer)) continue;
      const owner = owners.get(answer.correctOptionId);
      if (owner) {
        errors.push(`Reading Part ${position} items "${owner}" and "${item.stableKey}" require the same option.`);
      }
      owners.set(answer.correctOptionId, item.stableKey);
    }
  }

  // Part 1: unique notice association and 3 distinct choices A-C
  const p1 = partByPos.get(1);
  if (p1) {
    const p1Items = itemsByPartKey.get(p1.partKey) ?? [];
    if (p1.stimulus.kind !== "notices") {
      errors.push(`Reading Part 1 (${p1.partKey}) must use a notices stimulus.`);
    } else {
      const usedCardIds = new Set<string>();
      for (const [idx, item] of p1Items.entries()) {
        const qNum = resolveQuestionNumber(item.sourceRef, item.position);
        const card = resolveNoticeForItem(p1.stimulus.cards, qNum, idx);
        if (!card) {
          errors.push(`Reading Part 1 item "${item.stableKey}" does not resolve to a notice card.`);
        } else if (usedCardIds.has(card.id)) {
          errors.push(`Reading Part 1 notice card "${card.id}" is linked to multiple questions.`);
        } else {
          usedCardIds.add(card.id);
        }
        if (item.content.kind !== "single_choice" || item.content.options.length !== 3) {
          errors.push(`Reading Part 1 item "${item.stableKey}" must have 3 choices (A–C).`);
        }
      }
    }
  }

  // Part 2: shared option_bank with unique ids, matching items, and item/bank consistency
  const p2 = partByPos.get(2);
  if (p2) {
    const p2Items = itemsByPartKey.get(p2.partKey) ?? [];
    if (p2.stimulus.kind !== "option_bank") {
      errors.push(`Reading Part 2 (${p2.partKey}) must use an option_bank stimulus.`);
    } else {
      const bankIds = p2.stimulus.options.map((option) => option.id);
      const bankIdSet = new Set(bankIds);
      if (bankIds.length !== 8) {
        errors.push(`Reading Part 2 (${p2.partKey}) must have 8 choices (A–H).`);
      }
      if (bankIdSet.size !== bankIds.length) {
        errors.push(`Reading Part 2 (${p2.partKey}) option_bank must have unique option IDs.`);
      }
      for (const item of p2Items) {
        if (item.content.kind !== "matching") {
          errors.push(`Reading Part 2 item "${item.stableKey}" must use matching content.`);
          continue;
        }
        if (
          item.content.options &&
          !hasExactOptionIdSequence(
            item.content.options.map((option) => option.id),
            bankIds,
          )
        ) {
          errors.push(
            `Reading Part 2 item "${item.stableKey}" options must match the "${p2.partKey}" option_bank.`,
          );
        }
        const correctId =
          item.answerKey && "correctOptionId" in item.answerKey.answer
            ? item.answerKey.answer.correctOptionId
            : null;
        if (!correctId || !bankIdSet.has(correctId)) {
          errors.push(
            `Reading Part 2 item "${item.stableKey}" correctOptionId "${correctId ?? ""}" is missing from "${p2.partKey}" option_bank.`,
          );
        }
      }
    }
  }

  // Part 3: passage + single_choice items
  const p3 = partByPos.get(3);
  if (p3) {
    const p3Items = itemsByPartKey.get(p3.partKey) ?? [];
    if (p3.stimulus.kind !== "passage") {
      errors.push(`Reading Part 3 (${p3.partKey}) must use a passage stimulus.`);
    }
    for (const item of p3Items) {
      if (item.content.kind !== "single_choice" || item.content.options.length !== 4) {
        errors.push(`Reading Part 3 item "${item.stableKey}" must have 4 choices (A–D).`);
      }
    }
  }

  // Parts 4, 5, 6: gap consistency and Part 4 bank consistency
  for (const pos of [4, 5, 6] as const) {
    const part = partByPos.get(pos);
    if (!part) continue;
    if (part.stimulus.kind !== "passage") {
      errors.push(`Reading Part ${pos} (${part.partKey}) must use a passage stimulus.`);
      continue;
    }

    const partItems = itemsByPartKey.get(part.partKey) ?? [];
    const idByNum = new Map<number, string>();
    for (const item of partItems) {
      const qNum = resolveQuestionNumber(item.sourceRef, item.position);
      if (idByNum.has(qNum)) {
        errors.push(`Reading Part ${pos} has duplicate question number ${qNum}.`);
      }
      idByNum.set(qNum, item.stableKey);
    }

    const paragraphs =
      pos === 4 ? stripTrailingSentenceBank(part.stimulus.paragraphs).passageParagraphs : part.stimulus.paragraphs;
    const parsed = parsePassageGaps(paragraphs, idByNum);

    if (parsed.missingNumbers.length > 0) {
      errors.push(
        `Reading Part ${pos} passage is missing gap markers for question(s): ${parsed.missingNumbers.join(", ")}.`,
      );
    }
    if (parsed.duplicateNumbers.length > 0) {
      errors.push(
        `Reading Part ${pos} passage repeats gap marker(s): ${[...new Set(parsed.duplicateNumbers)].join(", ")}.`,
      );
    }
    if (parsed.unknownNumbers.length > 0) {
      errors.push(
        `Reading Part ${pos} passage has unmatched gap marker(s): ${[...new Set(parsed.unknownNumbers)].join(", ")}.`,
      );
    }

    if (pos === 4 && partItems.length > 0) {
      const firstItem = partItems[0]!;
      const firstOpts =
        firstItem.content.kind === "matching" ? (firstItem.content.options ?? []) : [];
      const expectedIds = firstOpts.map((option) => option.id);
      const expectedIdSet = new Set(expectedIds);
      if (expectedIds.length !== 8 || expectedIdSet.size !== expectedIds.length) {
        errors.push(`Reading Part 4 (${part.partKey}) items must share 8 distinct sentence options (A–H).`);
      } else {
        for (const item of partItems) {
          if (item.content.kind !== "matching") {
            errors.push(`Reading Part 4 item "${item.stableKey}" must use matching content.`);
            continue;
          }
          const ids = (item.content.options ?? []).map((option) => option.id);
          if (!hasExactOptionIdSequence(ids, expectedIds)) {
            errors.push(
              `Reading Part 4 item "${item.stableKey}" options must match the shared sentence bank in "${part.partKey}".`,
            );
          }
          const correctId =
            item.answerKey && "correctOptionId" in item.answerKey.answer
              ? item.answerKey.answer.correctOptionId
              : null;
          if (!correctId || !expectedIdSet.has(correctId)) {
            errors.push(
              `Reading Part 4 item "${item.stableKey}" correctOptionId "${correctId ?? ""}" is missing from "${part.partKey}" sentence bank.`,
            );
          }
        }
      }
    }

    if (pos === 5) {
      for (const item of partItems) {
        if (item.content.kind !== "single_choice" || item.content.options.length !== 4) {
          errors.push(`Reading Part 5 item "${item.stableKey}" must have 4 choices (A–D).`);
        }
      }
    }

    if (pos === 6) {
      for (const item of partItems) {
        if (item.content.kind !== "short_text") {
          errors.push(`Reading Part 6 item "${item.stableKey}" must use short_text content.`);
        }
      }
    }
  }

  return errors;
}

export function isItemAnswered(response: SavedTestResponse | undefined): boolean {
  return Boolean(response?.optionId?.trim() || response?.text?.trim());
}

export function getUniqueOptionOwners(
  items: ReadonlyArray<{ itemId: string; questionNumber: number }>,
  responses: Record<string, SavedTestResponse>,
): Map<string, number[]> {
  const owners = new Map<string, number[]>();
  for (const item of items) {
    const optionId = responses[item.itemId]?.optionId?.trim();
    if (!optionId) continue;
    const list = owners.get(optionId) ?? [];
    list.push(item.questionNumber);
    owners.set(optionId, list);
  }
  return owners;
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

import type {
  NoticeStyle,
  PassageSegment,
  ReadingBankOption,
  ReadingChoiceOption,
  ReadingNoticeCard,
} from "@/features/exercises/reading/types";

const GAP_TOKEN_RE = /\[(\d+)\](?:\s*_{2,})?|\((\d+)\)\s*_{2,}/g;
const TRAILING_BANK_RE = /^Sentence bank\s*:/i;

export const B1_PART_KEYS = [
  "part-1-notices",
  "part-2-matching",
  "part-3-reading",
  "part-4-gapped-text",
  "part-5-mc-cloze",
  "part-6-open-cloze",
] as const;

export function resolveQuestionNumber(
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

export function formatRangeLabel(questionNumbers: number[]): string {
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

export function parseBankParagraphFallback(paragraph: string): ReadingBankOption[] {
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

export function resolveNoticeForItem(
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

export function toChoiceOptions(
  rawOptions: Array<{ id: string; label: string; text?: string }>,
): ReadingChoiceOption[] {
  return rawOptions.map((option) => ({
    id: option.id,
    label: option.label,
    text: option.text ?? "",
  }));
}

export function hasExactOptionIdSequence(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, idx) => id === b[idx]);
}

/** Shared structural check used by both B1 reading import validation and runtime payload adaptation. */
export function hasB1SixPartStructure<
  TPart extends { position: number; partKey: string; stimulus: { kind: string } },
  TItem extends { content: { kind: string } },
>(args: {
  exerciseType: string;
  settings?: Record<string, unknown>;
  parts: ReadonlyArray<TPart>;
  items: ReadonlyArray<TItem>;
  isItemInPart: (item: TItem, part: TPart) => boolean;
  allowPartKeyShortcut?: boolean;
}): boolean {
  if (args.exerciseType !== "reading_test" || args.parts.length !== 6) return false;
  const layout = args.settings?.readingLayout;
  if (layout === "generic") return false;
  if (layout === "b1_six_part") return true;

  const byPos = new Map(args.parts.map((part) => [part.position, part]));
  const p1 = byPos.get(1);
  const p2 = byPos.get(2);
  const p3 = byPos.get(3);
  const p4 = byPos.get(4);
  const p5 = byPos.get(5);
  const p6 = byPos.get(6);
  if (!p1 || !p2 || !p3 || !p4 || !p5 || !p6) return false;

  if (
    args.allowPartKeyShortcut &&
    [p1.partKey, p2.partKey, p3.partKey, p4.partKey, p5.partKey, p6.partKey].every(
      (key, idx) => key === B1_PART_KEYS[idx],
    )
  ) {
    return true;
  }

  const p2HasMatching = args.items.some(
    (item) => args.isItemInPart(item, p2) && item.content.kind === "matching",
  );
  const p4HasMatching = args.items.some(
    (item) => args.isItemInPart(item, p4) && item.content.kind === "matching",
  );
  const p6HasShortText = args.items.some(
    (item) => args.isItemInPart(item, p6) && item.content.kind === "short_text",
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

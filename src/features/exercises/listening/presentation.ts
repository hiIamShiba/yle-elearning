import type {
  PartStimulus,
  StructuredExerciseItemPayload,
  StructuredExercisePayload,
} from "@/features/exercises/contracts/types";
import {
  LISTENING_PART_COUNTS,
  LISTENING_TOTAL_QUESTIONS,
  type BuildListeningPaperResult,
  type ListeningChoiceOption,
  type ListeningChoiceQuestion,
  type ListeningClassification,
  type ListeningGapQuestion,
  type ListeningNoteLine,
  type ListeningNoteSegment,
  type ListeningPictureOption,
  type ListeningPictureQuestion,
  type ListeningTrack,
} from "@/features/exercises/listening/types";
import type { SavedTestResponse } from "@/features/exercises/test-runner/types";

const B1_LISTENING_PART_KEYS = new Set(["part-1", "part-2", "part-3", "part-4"]);
const GAP_MARKER_REGEX = /\((\d+)\)\s*_{2,}/g;

const DEFAULT_PART_INSTRUCTIONS: Record<1 | 2 | 3 | 4, string> = {
  1: "For each question, choose the correct picture.",
  2: "You will hear six short dialogues. For each question, choose the correct answer.",
  3: "Write one or two words or a number or a date or a time in each gap.",
  4: "For each question, choose the correct answer.",
};

export function isListeningItemAnswered(response: SavedTestResponse | undefined): boolean {
  if (!response) return false;
  return Boolean(response.optionId?.trim() || response.text?.trim());
}

function stripObsoleteOptionLetters(text: string): string {
  return text
    .replace(/\s*\(A,\s*B,?\s*(?:or|and)\s*C\)/gi, "")
    .replace(/\s*control playback from the active part bar\.?/gi, "")
    .replace(/\s*you can move between parts and\s*$/gi, "")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+\./g, ".")
    .trim();
}

export function sanitizeDigitalListeningInstructions(
  partPosition: 1 | 2 | 3 | 4,
  rawInstructions: string | null | undefined,
  partStimulus: PartStimulus,
): { instructions: string; introParagraph: string | null } {
  const base = rawInstructions?.trim()
    ? stripObsoleteOptionLetters(rawInstructions)
    : DEFAULT_PART_INSTRUCTIONS[partPosition];
  const normalizedBase = base || DEFAULT_PART_INSTRUCTIONS[partPosition];

  if (partPosition === 3 && partStimulus.kind === "passage" && partStimulus.paragraphs.length > 0) {
    const first = partStimulus.paragraphs[0]!;
    if (!/\(\d+\)\s*_{2,}/.test(first)) {
      return {
        instructions: `${first.trim()} ${normalizedBase}`.trim(),
        introParagraph: first.trim(),
      };
    }
  }

  if (partPosition === 4 && partStimulus.kind === "passage" && partStimulus.paragraphs.length > 0) {
    const intro = partStimulus.paragraphs.map((p) => p.trim()).filter(Boolean).join("\n");
    if (intro) {
      return {
        instructions: `${intro} ${normalizedBase}`.trim(),
        introParagraph: intro,
      };
    }
  }

  return {
    instructions: normalizedBase,
    introParagraph: null,
  };
}

function resolvePrintedQuestionNumber(item: StructuredExerciseItemPayload): number {
  const rawRef = item.sourceRef?.questionNumber;
  if (typeof rawRef === "number" && Number.isInteger(rawRef)) return rawRef;
  if (typeof rawRef === "string" && /^\d+$/.test(rawRef.trim())) return Number(rawRef.trim());
  return item.position;
}

/**
 * Matches Part 3 printed gap markers (14..19) strictly to their short_text item IDs.
 * Preserves non-gap lines (e.g. Paper 3) and surrounding fragments (e.g. www.(19)____.com).
 * Returns null if any expected gap is missing, duplicated, or unmatched.
 */
export function parsePartThreeNoteLines(
  paragraphs: readonly string[],
  partThreeItems: readonly ListeningGapQuestion[],
): ListeningNoteLine[] | null {
  if (partThreeItems.length !== 6) return null;

  const itemByNumber = new Map<number, ListeningGapQuestion>();
  for (const item of partThreeItems) {
    if (itemByNumber.has(item.questionNumber)) return null;
    itemByNumber.set(item.questionNumber, item);
  }

  for (let n = 14; n <= 19; n += 1) {
    if (!itemByNumber.has(n)) return null;
  }

  const seenGaps = new Set<number>();
  const lines: ListeningNoteLine[] = [];

  for (let index = 0; index < paragraphs.length; index += 1) {
    const paragraph = paragraphs[index]!;
    const hasGap = /\(\d+\)\s*_{2,}/.test(paragraph);
    // Drop the opening context sentence once moved into the instructions panel.
    if (index === 0 && !hasGap) continue;

    const segments: ListeningNoteSegment[] = [];
    let cursor = 0;
    GAP_MARKER_REGEX.lastIndex = 0;
    let match = GAP_MARKER_REGEX.exec(paragraph);

    while (match !== null) {
      const gapNum = Number(match[1]);
      const target = itemByNumber.get(gapNum);
      if (!target || seenGaps.has(gapNum)) return null;

      if (match.index > cursor) {
        segments.push({ kind: "text", text: paragraph.slice(cursor, match.index) });
      }
      segments.push({
        kind: "gap",
        questionNumber: gapNum,
        itemId: target.itemId,
        maxWords: target.maxWords,
      });
      seenGaps.add(gapNum);
      cursor = match.index + match[0].length;
      match = GAP_MARKER_REGEX.exec(paragraph);
    }

    if (cursor < paragraph.length) {
      segments.push({ kind: "text", text: paragraph.slice(cursor) });
    }
    if (segments.length > 0) {
      lines.push({ segments });
    }
  }

  if (seenGaps.size !== 6) return null;
  return lines;
}

function hasDistinctIds(options: readonly { id: string }[], count: number): boolean {
  return (
    options.length === count &&
    options.every((option) => option.id.trim().length > 0) &&
    new Set(options.map((option) => option.id)).size === count
  );
}

export function buildListeningPaperModel(
  exercise: StructuredExercisePayload,
): BuildListeningPaperResult {
  const layout = exercise.settings.listeningLayout;
  if (exercise.exerciseType !== "listening_test" || layout === "generic") {
    return { ok: false, reason: "generic" };
  }

  const orderedParts = [...exercise.parts].sort((a, b) => a.position - b.position);
  const hasB1PartKeys = orderedParts.some((part) => B1_LISTENING_PART_KEYS.has(part.partKey));
  const looksLikeFourPartB1 =
    layout === "b1_four_part" ||
    (orderedParts.length === 4 && (hasB1PartKeys || exercise.items.length === LISTENING_TOTAL_QUESTIONS));

  if (!looksLikeFourPartB1) {
    return { ok: false, reason: "generic" };
  }

  if (orderedParts.length !== 4) {
    return { ok: false, reason: "invalid", message: "Expected 4 ordered listening parts." };
  }
  for (let idx = 0; idx < 4; idx += 1) {
    if (orderedParts[idx]!.position !== idx + 1) {
      return { ok: false, reason: "invalid", message: "Listening parts must be ordered 1 to 4." };
    }
  }

  if (new Set(orderedParts.map((part) => part.id)).size !== 4) {
    return { ok: false, reason: "invalid", message: "Listening parts must have distinct IDs." };
  }

  const orderedItems = [...exercise.items].sort((a, b) => a.position - b.position);
  if (orderedItems.length !== LISTENING_TOTAL_QUESTIONS) {
    return {
      ok: false,
      reason: "invalid",
      message: `Expected ${LISTENING_TOTAL_QUESTIONS} listening questions.`,
    };
  }
  if (new Set(orderedItems.map((item) => item.id)).size !== LISTENING_TOTAL_QUESTIONS) {
    return { ok: false, reason: "invalid", message: "Listening items must have distinct IDs." };
  }

  const itemsByPart = new Map<string, StructuredExerciseItemPayload[]>();
  for (const part of orderedParts) {
    itemsByPart.set(part.id, []);
  }
  for (const item of orderedItems) {
    if (item.itemKind !== "question" || !item.partId || !itemsByPart.has(item.partId)) {
      return { ok: false, reason: "invalid", message: "Invalid listening item membership." };
    }
    itemsByPart.get(item.partId)!.push(item);
  }

  for (let idx = 0; idx < 4; idx += 1) {
    const partItems = itemsByPart.get(orderedParts[idx]!.id)!;
    if (partItems.length !== LISTENING_PART_COUNTS[idx]) {
      return {
        ok: false,
        reason: "invalid",
        message: `Part ${idx + 1} must contain ${LISTENING_PART_COUNTS[idx]} questions.`,
      };
    }
  }

  // Validate global numbering 1..25 in position order.
  for (let idx = 0; idx < orderedItems.length; idx += 1) {
    const expected = idx + 1;
    const item = orderedItems[idx]!;
    if (item.position !== expected) {
      return {
        ok: false,
        reason: "invalid",
        message: `Question positions must be consecutive starting at 1 (missing ${expected}).`,
      };
    }
    if (item.sourceRef?.questionNumber !== undefined) {
      const printed = resolvePrintedQuestionNumber(item);
      if (printed !== expected) {
        return {
          ok: false,
          reason: "invalid",
          message: `Question ${expected} source reference does not match position.`,
        };
      }
    }
  }

  const [rawPart1, rawPart2, rawPart3, rawPart4] = orderedParts as [
    (typeof orderedParts)[number],
    (typeof orderedParts)[number],
    (typeof orderedParts)[number],
    (typeof orderedParts)[number],
  ];

  // Part 1: 7 picture-choice questions, 3 picture options each.
  const part1Items: ListeningPictureQuestion[] = [];
  for (const item of itemsByPart.get(rawPart1.id)!) {
    if (item.content.kind !== "single_choice" || !hasDistinctIds(item.content.options, 3)) {
      return {
        ok: false,
        reason: "invalid",
        message: `Question ${item.position} must have 3 distinct picture options.`,
      };
    }
    const pictureOptions: ListeningPictureOption[] = [];
    for (const opt of item.content.options) {
      const resolved = item.optionImages[opt.id] ?? null;
      const imageKey = opt.imageObjectKey ?? null;
      if (!resolved && !imageKey) {
        return {
          ok: false,
          reason: "invalid",
          message: `Question ${item.position} option ${opt.label} is missing its picture.`,
        };
      }
      pictureOptions.push({
        id: opt.id,
        label: opt.label,
        alt: opt.imageAlt?.trim() || resolved?.altText?.trim() || `Option ${opt.label} for question ${item.position}`,
        media: resolved,
        imageObjectKey: imageKey,
      });
    }
    part1Items.push({
      itemId: item.id,
      stableKey: item.stableKey,
      questionNumber: item.position,
      stem: item.content.stem,
      options: pictureOptions as [ListeningPictureOption, ListeningPictureOption, ListeningPictureOption],
    });
  }

  // Helper for Parts 2 and 4 text choices.
  function parseChoiceQuestions(partItems: readonly StructuredExerciseItemPayload[]): ListeningChoiceQuestion[] | null {
    const out: ListeningChoiceQuestion[] = [];
    for (const item of partItems) {
      if (item.content.kind !== "single_choice" || !hasDistinctIds(item.content.options, 3)) {
        return null;
      }
      const options: ListeningChoiceOption[] = [];
      for (const opt of item.content.options) {
        const text = opt.text?.trim() ?? "";
        if (!text) return null;
        options.push({ id: opt.id, label: opt.label, text });
      }
      out.push({
        itemId: item.id,
        stableKey: item.stableKey,
        questionNumber: item.position,
        stem: item.content.stem,
        options: options as [ListeningChoiceOption, ListeningChoiceOption, ListeningChoiceOption],
      });
    }
    return out;
  }

  const part2Items = parseChoiceQuestions(itemsByPart.get(rawPart2.id)!);
  if (!part2Items) {
    return { ok: false, reason: "invalid", message: "Part 2 questions must have 3 text options each." };
  }

  // Part 3: 6 short_text gaps mapped by printed gap number.
  const part3Items: ListeningGapQuestion[] = [];
  for (const item of itemsByPart.get(rawPart3.id)!) {
    if (item.content.kind !== "short_text") {
      return { ok: false, reason: "invalid", message: "Part 3 items must be short_text." };
    }
    part3Items.push({
      itemId: item.id,
      stableKey: item.stableKey,
      questionNumber: item.position,
      stem: item.content.stem,
      maxWords: item.content.maxWords ?? null,
    });
  }
  if (rawPart3.stimulus.kind !== "passage") {
    return { ok: false, reason: "invalid", message: "Part 3 must include a notes passage stimulus." };
  }
  const noteLines = parsePartThreeNoteLines(rawPart3.stimulus.paragraphs, part3Items);
  if (!noteLines) {
    return {
      ok: false,
      reason: "invalid",
      message: "Part 3 notes must map printed gap numbers 14–19 uniquely to items.",
    };
  }

  const part4Items = parseChoiceQuestions(itemsByPart.get(rawPart4.id)!);
  if (!part4Items) {
    return { ok: false, reason: "invalid", message: "Part 4 questions must have 3 text options each." };
  }

  // Verify all 4 ordered recordings are present before permitting digital Listening Play.
  const tracks: ListeningTrack[] = [];
  for (let idx = 0; idx < 4; idx += 1) {
    const part = orderedParts[idx]!;
    if (!part.audio || !part.audio.mediaAssetId.trim() || !part.audio.url.trim()) {
      return {
        ok: false,
        reason: "missing_audio",
        message: `Required audio recording for ${part.title} is missing or unavailable.`,
      };
    }
    tracks.push({
      trackIndex: idx as 0 | 1 | 2 | 3,
      partId: part.id,
      partKey: part.partKey,
      partTitle: part.title,
      mediaAssetId: part.audio.mediaAssetId,
      url: part.audio.url,
      expiresAt: part.audio.expiresAt,
      durationMs: part.audio.durationMs,
    });
  }

  const part1Instr = sanitizeDigitalListeningInstructions(1, rawPart1.instructions, rawPart1.stimulus);
  const part2Instr = sanitizeDigitalListeningInstructions(2, rawPart2.instructions, rawPart2.stimulus);
  const part3Instr = sanitizeDigitalListeningInstructions(3, rawPart3.instructions, rawPart3.stimulus);
  const part4Instr = sanitizeDigitalListeningInstructions(4, rawPart4.instructions, rawPart4.stimulus);

  return {
    ok: true,
    model: {
      exerciseId: exercise.exerciseId,
      slug: exercise.slug,
      title: exercise.title,
      totalQuestions: 25,
      parts: [
        {
          partKind: "picture_choice",
          partId: rawPart1.id,
          partKey: rawPart1.partKey,
          position: 1,
          title: rawPart1.title,
          questionRangeLabel: "Questions 1–7",
          instructions: part1Instr.instructions,
          items: part1Items,
        },
        {
          partKind: "text_choice",
          partId: rawPart2.id,
          partKey: rawPart2.partKey,
          position: 2,
          title: rawPart2.title,
          questionRangeLabel: "Questions 8–13",
          instructions: part2Instr.instructions,
          items: part2Items,
        },
        {
          partKind: "note_completion",
          partId: rawPart3.id,
          partKey: rawPart3.partKey,
          position: 3,
          title: rawPart3.title,
          questionRangeLabel: "Questions 14–19",
          instructions: part3Instr.instructions,
          noteTitle: rawPart3.stimulus.title?.trim() || null,
          noteLines,
          items: part3Items,
        },
        {
          partKind: "interview_choice",
          partId: rawPart4.id,
          partKey: rawPart4.partKey,
          position: 4,
          title: rawPart4.title,
          questionRangeLabel: "Questions 20–25",
          instructions: part4Instr.instructions,
          interviewIntro: part4Instr.introParagraph,
          items: part4Items,
        },
      ],
      tracks: tracks as [ListeningTrack, ListeningTrack, ListeningTrack, ListeningTrack],
      mediaSequence: tracks.map((track) => track.mediaAssetId).join(","),
      itemOrder: orderedItems.map((item) => item.id),
    },
  };
}

export function classifyDigitalListening(exercise: StructuredExercisePayload): ListeningClassification {
  const result = buildListeningPaperModel(exercise);
  return result.ok ? "digital" : result.reason;
}

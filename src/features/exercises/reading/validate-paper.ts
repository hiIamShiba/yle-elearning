import type { StructuredExerciseImport } from "@/features/exercises/contracts/types";
import {
  hasB1SixPartStructure,
  hasExactOptionIdSequence,
  parsePassageGaps,
  resolveNoticeForItem,
  resolveQuestionNumber,
  stripTrailingSentenceBank,
} from "@/features/exercises/reading/parsing";

export function isB1ReadingPaperImport(input: StructuredExerciseImport): boolean {
  return hasB1SixPartStructure({
    exerciseType: input.exerciseType,
    settings: input.settings,
    parts: input.parts,
    items: input.items,
    isItemInPart: (item, part) => item.partKey === part.partKey,
    allowPartKeyShortcut: true,
  });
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

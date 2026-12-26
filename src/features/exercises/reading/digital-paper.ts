import type { StructuredExercisePayload } from "@/features/exercises/contracts/types";
import { B1_PART_KEYS } from "@/features/exercises/reading/parsing";
import { buildReadingPaperModel, getOtherOptionOwner, isB1ReadingPaperPayload } from "@/features/exercises/reading/presentation";
import type { ReadingPart2Model, ReadingPart4Model } from "@/features/exercises/reading/types";
import type { SavedTestResponse } from "@/features/exercises/test-runner/types";

const questionCounts = [5, 5, 5, 5, 6, 6];

function hasDistinctOptions(options: readonly { id: string; label: string }[], count: number) {
  return (
    options.length === count &&
    options.every((option) => option.id.trim() && option.label.trim()) &&
    new Set(options.map((option) => option.id)).size === count &&
    new Set(options.map((option) => option.label)).size === count
  );
}

/** Validate the public payload independently of the more permissive preview and legacy model. */
export function classifyDigitalReading(exercise: StructuredExercisePayload): "digital" | "generic" | "invalid" {
  const layout = exercise.settings.readingLayout;
  if (exercise.exerciseType !== "reading_test" || layout === "generic") return "generic";

  // A damaged stimulus or missing matching item can prevent structural detection.
  const partKeys = new Set(exercise.parts.map((part) => part.partKey));
  const hasPaperKeys = B1_PART_KEYS.filter((key) => partKeys.has(key)).length >= B1_PART_KEYS.length - 1;
  if (layout !== "b1_six_part" && !hasPaperKeys && !isB1ReadingPaperPayload(exercise)) {
    return "generic";
  }

  const model = buildReadingPaperModel(exercise);
  if (!model || model.totalQuestions !== 32 || exercise.items.length !== 32) return "invalid";
  const items = new Map(exercise.items.map((item) => [item.id, item]));
  if (items.size !== 32 || new Set(exercise.parts.map((part) => part.id)).size !== 6) return "invalid";

  let number = 0;
  for (const part of model.parts) {
    if (part.items.length !== questionCounts[part.position - 1]) return "invalid";
    for (const question of part.items) {
      number++;
      const item = items.get(question.itemId);
      if (
        !item || item.itemKind !== "question" || item.position !== number ||
        question.questionNumber !== number || item.partId !== part.partId
      ) return "invalid";
      const sourceNumber = item.sourceRef?.questionNumber;
      if (sourceNumber !== undefined && (!/^\d+$/.test(String(sourceNumber)) || Number(sourceNumber) !== number)) {
        return "invalid";
      }
      if ("options" in question && !hasDistinctOptions(question.options, part.position === 1 ? 3 : 4)) {
        return "invalid";
      }
    }
    if ("bank" in part) {
      const source = exercise.parts.find((entry) => entry.id === part.partId);
      if (source?.metadata.uniqueOptions === false || !hasDistinctOptions(part.bank, 8)) return "invalid";
    }
  }

  const [notices, , , , , openCloze] = model.parts;
  const stimulus = exercise.parts.find((part) => part.position === 1)?.stimulus;
  if (
    stimulus?.kind !== "notices" || stimulus.cards.length !== 5 ||
    new Set(notices.items.map((question) => question.notice.id)).size !== 5
  ) return "invalid";
  if (openCloze.items.some((question) => question.maxWords !== 1)) return "invalid";
  return "digital";
}

export const matchingLabels = {
  matching_people: { targetName: "Question", optionName: "Option" },
  missing_sentences: { targetName: "Gap", optionName: "Sentence" },
} as const;

export function matchingPlacement(
  part: ReadingPart2Model | ReadingPart4Model,
  responses: Record<string, SavedTestResponse>,
  itemId: string,
  optionId: string,
) {
  const target = part.items.find((item) => item.itemId === itemId);
  const option = part.bank.find((entry) => entry.id === optionId);
  if (!target || !option) return null;
  const { targetName, optionName } = matchingLabels[part.role];
  const owner = getOtherOptionOwner(optionId, itemId, part.items, responses);
  if (owner !== null) {
    return { message: `${optionName} ${option.label} is already used in ${targetName} ${owner}.` };
  }
  const previous = part.bank.find((entry) => entry.id === responses[itemId]?.optionId?.trim());
  if (previous?.id === optionId) return null;
  const action = previous ? `replaced ${previous.label}` : "placed";
  return {
    message: `${optionName} ${option.label} ${action} in ${targetName} ${target.questionNumber}.`,
    answer: { optionId },
  };
}

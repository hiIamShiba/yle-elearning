import type {
  StructuredExerciseImport,
  StructuredExercisePayload,
} from "@/features/exercises/contracts/types";

export function importToPayload(
  data: StructuredExerciseImport,
  exerciseId = "test-exercise-id",
): StructuredExercisePayload {
  const partIds = new Map(data.parts.map((part, idx) => [part.partKey, `part-${idx + 1}`]));
  return {
    exerciseId,
    slug: data.slug,
    title: data.title,
    exerciseType: data.exerciseType,
    instructions: data.instructions ?? null,
    difficulty: data.difficulty ?? null,
    settings: data.settings,
    parts: data.parts.map((part) => ({
      id: partIds.get(part.partKey)!,
      partKey: part.partKey,
      position: part.position,
      title: part.title,
      instructions: part.instructions ?? null,
      stimulus: part.stimulus,
      metadata: part.metadata,
      audio: null,
      stimulusImage: null,
    })),
    items: data.items.map((item, idx) => ({
      id: `item-${idx + 1}`,
      partId: partIds.get(item.partKey)!,
      stableKey: item.stableKey,
      position: item.position,
      itemKind: item.itemKind,
      prompt: item.prompt ?? null,
      content: item.content,
      sourceRef: item.sourceRef ?? null,
      optionImages: {},
    })),
  };
}

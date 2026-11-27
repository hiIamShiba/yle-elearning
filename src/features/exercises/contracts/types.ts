import type { z } from "zod";
import type {
  exactOptionKeySchema,
  exercisePartImportSchema,
  itemAnswerKeySchema,
  itemContentSchema,
  normalizedTextKeySchema,
  partStimulusSchema,
  selfCheckKeySchema,
  sourceRefSchema,
  structuredExerciseImportSchema,
  structuredItemImportSchema,
} from "@/features/exercises/contracts/schemas";
import type { StructuredExerciseType } from "@/features/exercises/registry";

export type PartStimulus = z.infer<typeof partStimulusSchema>;
export type ItemContent = z.infer<typeof itemContentSchema>;
export type SourceRef = z.infer<typeof sourceRefSchema>;
export type ExactOptionKey = z.infer<typeof exactOptionKeySchema>;
export type NormalizedTextKey = z.infer<typeof normalizedTextKeySchema>;
export type SelfCheckKey = z.infer<typeof selfCheckKeySchema>;
export type ItemAnswerKey = z.infer<typeof itemAnswerKeySchema>;
export type ExercisePartImport = z.infer<typeof exercisePartImportSchema>;
export type StructuredItemImport = z.infer<typeof structuredItemImportSchema>;
export type StructuredExerciseImport = z.infer<typeof structuredExerciseImportSchema>;

export type ResolvedMediaAsset = {
  mediaAssetId: string;
  role: "part_audio" | "stimulus_image" | "option_image";
  slotKey: string;
  altText: string | null;
  url: string;
  expiresAt: string;
  durationMs: number | null;
};

export type StructuredExercisePartPayload = {
  id: string;
  partKey: string;
  position: number;
  title: string;
  instructions: string | null;
  stimulus: PartStimulus;
  metadata: Record<string, unknown>;
  audio: ResolvedMediaAsset | null;
  stimulusImage: ResolvedMediaAsset | null;
};

export type StructuredExerciseItemPayload = {
  id: string;
  partId: string | null;
  stableKey: string | null;
  position: number;
  itemKind: "question" | "study_card" | "theory_block" | "self_check";
  prompt: string | null;
  content: ItemContent;
  sourceRef: SourceRef | null;
  optionImages: Record<string, ResolvedMediaAsset>;
};

export type StructuredExercisePayload = {
  exerciseId: string;
  slug: string;
  title: string;
  exerciseType: StructuredExerciseType;
  instructions: string | null;
  difficulty: string | null;
  settings: Record<string, unknown>;
  parts: StructuredExercisePartPayload[];
  items: StructuredExerciseItemPayload[];
};

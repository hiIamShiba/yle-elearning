import { itemContentSchema, partStimulusSchema, sourceRefSchema } from "@/features/exercises/contracts/schemas";
import type {
  ResolvedMediaAsset,
  StructuredExerciseItemPayload,
  StructuredExercisePartPayload,
} from "@/features/exercises/contracts/types";

export type RawStructuredPartRow = {
  id: string;
  part_key: string;
  position: number;
  title: string;
  instructions: string | null;
  stimulus: unknown;
  metadata: unknown;
};

export type RawStructuredItemRow = {
  id: string;
  part_id: string | null;
  stable_key: string | null;
  position: number;
  item_kind: string;
  prompt: string | null;
  content: unknown;
  source_ref: unknown;
};

export type ResolvedStructuredMediaLink = {
  partId: string | null;
  itemId: string | null;
  asset: ResolvedMediaAsset;
};

export type AssembleStructuredResult =
  | {
      ok: true;
      parts: StructuredExercisePartPayload[];
      items: StructuredExerciseItemPayload[];
    }
  | {
      ok: false;
      error: string;
    };

export function assembleStructuredPartsAndItems(args: {
  rawParts: readonly RawStructuredPartRow[];
  rawItems: readonly RawStructuredItemRow[];
  resolvedLinks: readonly ResolvedStructuredMediaLink[];
}): AssembleStructuredResult {
  const parts: StructuredExercisePartPayload[] = args.rawParts.map((part) => {
    const parsedStimulus = partStimulusSchema.safeParse(part.stimulus);
    const metadata =
      part.metadata && typeof part.metadata === "object" && !Array.isArray(part.metadata)
        ? (part.metadata as Record<string, unknown>)
        : {};
    const audio =
      args.resolvedLinks.find((link) => link.partId === part.id && link.asset.role === "part_audio")
        ?.asset ?? null;
    const stimulusImage =
      args.resolvedLinks.find((link) => link.partId === part.id && link.asset.role === "stimulus_image")
        ?.asset ?? null;
    return {
      id: part.id,
      partKey: part.part_key,
      position: part.position,
      title: part.title,
      instructions: part.instructions,
      stimulus: parsedStimulus.success ? parsedStimulus.data : { kind: "none" as const },
      metadata,
      audio,
      stimulusImage,
    };
  });

  const items: StructuredExerciseItemPayload[] = [];
  for (const item of args.rawItems) {
    const parsedContent = itemContentSchema.safeParse(item.content);
    if (!parsedContent.success) {
      return { ok: false, error: "Exercise contains invalid item content." };
    }
    if (
      item.item_kind !== "question" &&
      item.item_kind !== "study_card" &&
      item.item_kind !== "theory_block" &&
      item.item_kind !== "self_check"
    ) {
      return { ok: false, error: "Exercise contains an invalid item type." };
    }
    const parsedRef = item.source_ref ? sourceRefSchema.safeParse(item.source_ref) : null;
    const optionImages: Record<string, ResolvedMediaAsset> = {};
    for (const link of args.resolvedLinks) {
      if (link.itemId === item.id && link.asset.role === "option_image") {
        optionImages[link.asset.slotKey] = link.asset;
      }
    }
    items.push({
      id: item.id,
      partId: item.part_id,
      stableKey: item.stable_key,
      position: item.position,
      itemKind: item.item_kind,
      prompt: item.prompt,
      content: parsedContent.data,
      sourceRef: parsedRef?.success ? parsedRef.data : null,
      optionImages,
    });
  }

  return { ok: true, parts, items };
}

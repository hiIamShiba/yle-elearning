import "server-only";

import { notFound } from "next/navigation";
import { z } from "zod";
import { managedExercise } from "@/features/content/queries";
import {
  itemContentSchema,
  partStimulusSchema,
  sourceRefSchema,
} from "@/features/exercises/contracts/schemas";
import type {
  PartStimulus,
  ResolvedMediaAsset,
  SourceRef,
  ItemContent,
} from "@/features/exercises/contracts/types";
import { isKnownExerciseType, type ExerciseType } from "@/features/exercises/registry";
import type { MediaObjectKey } from "@/lib/media/object-key";
import { readObjectKeyAsService } from "@/lib/media/register";
import { presignDownloadUrl } from "@/lib/media/storage";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

export type PreviewDictationItem = {
  id: string;
  position: number;
  prompt: string | null;
  transcript: string | null;
  scoringConfig: Record<string, unknown> | null;
  audioUrl: string | null;
  startMs: number | null;
  endMs: number | null;
  mediaState: string | null;
};

export type PreviewAnswerKeySummary = {
  mode: string;
  summary: string;
  explanation: string | null;
  rubric: string | null;
};

export type PreviewStructuredPart = {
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

export type PreviewStructuredItem = {
  id: string;
  partId: string | null;
  stableKey: string | null;
  position: number;
  itemKind: string;
  prompt: string | null;
  content: ItemContent | null;
  sourceRef: SourceRef | null;
  optionImages: Record<string, ResolvedMediaAsset>;
  answerKey: PreviewAnswerKeySummary | null;
};

export type StaffExercisePreviewPayload = {
  exercise: {
    id: string;
    slug: string;
    title: string;
    exerciseType: ExerciseType;
    instructions: string | null;
    difficulty: string | null;
    isPublished: boolean;
    contentRevision: number;
    courseName: string;
    skillName: string;
    settings: Record<string, unknown>;
  };
  dictationItems: PreviewDictationItem[];
  parts: PreviewStructuredPart[];
  items: PreviewStructuredItem[];
};

function summarizeAnswerKey(
  answer: unknown,
  scoringConfig: unknown,
): PreviewAnswerKeySummary | null {
  const ans =
    answer && typeof answer === "object" && !Array.isArray(answer)
      ? (answer as Record<string, unknown>)
      : null;
  const cfg =
    scoringConfig && typeof scoringConfig === "object" && !Array.isArray(scoringConfig)
      ? (scoringConfig as Record<string, unknown>)
      : null;
  if (!ans) return null;

  const mode = typeof cfg?.mode === "string" ? cfg.mode : "key";
  const explanation = typeof ans.explanation === "string" ? ans.explanation : null;
  const rubric = typeof ans.rubric === "string" ? ans.rubric : null;

  if (typeof ans.correctOptionId === "string") {
    return {
      mode,
      summary: `Correct option: ${ans.correctOptionId}`,
      explanation,
      rubric,
    };
  }
  if (Array.isArray(ans.acceptedAnswers)) {
    const list = ans.acceptedAnswers.filter((v): v is string => typeof v === "string");
    return {
      mode,
      summary: `Accepted answers: ${list.join(" | ")}`,
      explanation,
      rubric,
    };
  }
  if (Array.isArray(ans.modelAnswers)) {
    const list = ans.modelAnswers.filter((v): v is string => typeof v === "string");
    return {
      mode,
      summary: `Model answers: ${list.join(" | ")}`,
      explanation,
      rubric,
    };
  }
  if (typeof ans.transcript === "string") {
    return {
      mode,
      summary: ans.transcript,
      explanation,
      rubric,
    };
  }
  return {
    mode,
    summary: JSON.stringify(ans),
    explanation,
    rubric,
  };
}

async function tryPresignReadyAsset(
  mediaAssetId: string,
  assetInfo: { upload_state: string; duration_ms: number | null } | undefined,
): Promise<{ url: string; expiresAt: string; durationMs: number | null } | null> {
  if (!assetInfo || assetInfo.upload_state !== "ready") return null;
  try {
    const objectKey = await readObjectKeyAsService(mediaAssetId);
    if (!objectKey) return null;
    const signed = await presignDownloadUrl(objectKey as MediaObjectKey);
    return { url: signed.url, expiresAt: signed.expiresAt, durationMs: assetInfo.duration_ms };
  } catch {
    return null;
  }
}

/**
 * Loads full read-only staff preview (including drafts and grading keys) for an authorized
 * teacher or admin without creating or mutating any learner attempt or study completion rows.
 */
export async function loadStaffExercisePreview(
  exerciseId: string,
): Promise<StaffExercisePreviewPayload> {
  if (!z.uuid().safeParse(exerciseId).success) notFound();
  await managedExercise(exerciseId);

  const admin = getSupabaseAdminClient();
  const { data: exercise, error: exError } = await admin
    .from("exercises")
    .select(
      "id, slug, title, exercise_type, instructions, difficulty, settings, is_published, content_revision, course_id, skill_id",
    )
    .eq("id", exerciseId)
    .maybeSingle();

  if (exError || !exercise || !isKnownExerciseType(exercise.exercise_type)) {
    notFound();
  }

  const [{ data: course }, { data: skill }, { data: rawParts }, { data: rawItems }, { data: rawLinks }] =
    await Promise.all([
      exercise.course_id
        ? admin.from("courses").select("id, name").eq("id", exercise.course_id).maybeSingle()
        : Promise.resolve({ data: null }),
      admin.from("skills").select("id, name").eq("id", exercise.skill_id).maybeSingle(),
      admin
        .from("exercise_parts")
        .select("id, part_key, position, title, instructions, stimulus, metadata")
        .eq("exercise_id", exercise.id)
        .order("position"),
      admin
        .from("exercise_items")
        .select("id, part_id, stable_key, position, item_kind, prompt, content, source_ref, media_segment_id")
        .eq("exercise_id", exercise.id)
        .order("position"),
      admin
        .from("exercise_media_links")
        .select("id, part_id, exercise_item_id, media_asset_id, role, slot_key, alt_text")
        .eq("exercise_id", exercise.id),
    ]);

  const items = rawItems ?? [];
  const itemIds = items.map((item) => item.id);
  const segmentIds = items
    .map((item) => item.media_segment_id)
    .filter((id): id is string => typeof id === "string");

  const [{ data: rawKeys }, { data: rawSegments }] = await Promise.all([
    itemIds.length
      ? admin.from("answer_keys").select("exercise_item_id, answer, scoring_config").in("exercise_item_id", itemIds)
      : Promise.resolve({ data: [] }),
    segmentIds.length
      ? admin.from("media_segments").select("id, media_asset_id, start_ms, end_ms").in("id", segmentIds)
      : Promise.resolve({ data: [] }),
  ]);

  const allAssetIds = [
    ...new Set([
      ...(rawLinks ?? []).map((link) => link.media_asset_id),
      ...(rawSegments ?? []).map((seg) => seg.media_asset_id),
    ]),
  ];

  const { data: rawAssets } = allAssetIds.length
    ? await admin.from("media_assets").select("id, upload_state, duration_ms").in("id", allAssetIds)
    : { data: [] };

  const assetMap = new Map((rawAssets ?? []).map((asset) => [asset.id, asset]));
  const signedMap = new Map<string, { url: string; expiresAt: string; durationMs: number | null }>();

  for (const assetId of allAssetIds) {
    const signed = await tryPresignReadyAsset(assetId, assetMap.get(assetId));
    if (signed) signedMap.set(assetId, signed);
  }

  const keyMap = new Map((rawKeys ?? []).map((key) => [key.exercise_item_id, key]));
  const segmentMap = new Map((rawSegments ?? []).map((seg) => [seg.id, seg]));

  const dictationItems: PreviewDictationItem[] =
    exercise.exercise_type === "dictation"
      ? items.map((item) => {
          const segment = item.media_segment_id ? segmentMap.get(item.media_segment_id) : undefined;
          const signed = segment ? signedMap.get(segment.media_asset_id) : undefined;
          const asset = segment ? assetMap.get(segment.media_asset_id) : undefined;
          const key = keyMap.get(item.id);
          const ansObj =
            key?.answer && typeof key.answer === "object" && !Array.isArray(key.answer)
              ? (key.answer as Record<string, unknown>)
              : null;
          const cfgObj =
            key?.scoring_config &&
            typeof key.scoring_config === "object" &&
            !Array.isArray(key.scoring_config)
              ? (key.scoring_config as Record<string, unknown>)
              : null;
          return {
            id: item.id,
            position: item.position,
            prompt: item.prompt,
            transcript: typeof ansObj?.transcript === "string" ? ansObj.transcript : null,
            scoringConfig: cfgObj,
            audioUrl: signed?.url ?? null,
            startMs: segment?.start_ms ?? null,
            endMs: segment?.end_ms ?? null,
            mediaState: asset?.upload_state ?? (segment ? "missing" : "unattached"),
          };
        })
      : [];

  const resolvedLinks: Array<{ partId: string | null; itemId: string | null; asset: ResolvedMediaAsset }> = [];
  for (const link of rawLinks ?? []) {
    const signed = signedMap.get(link.media_asset_id);
    if (!signed) continue;
    if (link.role !== "part_audio" && link.role !== "stimulus_image" && link.role !== "option_image") continue;
    resolvedLinks.push({
      partId: link.part_id,
      itemId: link.exercise_item_id,
      asset: {
        mediaAssetId: link.media_asset_id,
        role: link.role,
        slotKey: link.slot_key,
        altText: link.alt_text,
        url: signed.url,
        expiresAt: signed.expiresAt,
        durationMs: signed.durationMs,
      },
    });
  }

  const parts: PreviewStructuredPart[] = (rawParts ?? []).map((part) => {
    const parsedStimulus = partStimulusSchema.safeParse(part.stimulus);
    const stimulus = parsedStimulus.success ? parsedStimulus.data : ({ kind: "none" } as const);
    const metadata =
      part.metadata && typeof part.metadata === "object" && !Array.isArray(part.metadata)
        ? (part.metadata as Record<string, unknown>)
        : {};
    return {
      id: part.id,
      partKey: part.part_key,
      position: part.position,
      title: part.title,
      instructions: part.instructions,
      stimulus,
      metadata,
      audio: resolvedLinks.find((l) => l.partId === part.id && l.asset.role === "part_audio")?.asset ?? null,
      stimulusImage:
        resolvedLinks.find((l) => l.partId === part.id && l.asset.role === "stimulus_image")?.asset ?? null,
    };
  });

  const structuredItems: PreviewStructuredItem[] =
    exercise.exercise_type === "dictation"
      ? []
      : items.map((item) => {
          const parsedContent = itemContentSchema.safeParse(item.content);
          const parsedRef = item.source_ref ? sourceRefSchema.safeParse(item.source_ref) : null;
          const optionImages: Record<string, ResolvedMediaAsset> = {};
          for (const link of resolvedLinks) {
            if (link.itemId === item.id && link.asset.role === "option_image") {
              optionImages[link.asset.slotKey] = link.asset;
            }
          }
          const key = keyMap.get(item.id);
          return {
            id: item.id,
            partId: item.part_id,
            stableKey: item.stable_key,
            position: item.position,
            itemKind: item.item_kind,
            prompt: item.prompt,
            content: parsedContent.success ? parsedContent.data : null,
            sourceRef: parsedRef?.success ? parsedRef.data : null,
            optionImages,
            answerKey: key ? summarizeAnswerKey(key.answer, key.scoring_config) : null,
          };
        });

  const settings =
    exercise.settings && typeof exercise.settings === "object" && !Array.isArray(exercise.settings)
      ? (exercise.settings as Record<string, unknown>)
      : {};

  return {
    exercise: {
      id: exercise.id,
      slug: exercise.slug,
      title: exercise.title,
      exerciseType: exercise.exercise_type,
      instructions: exercise.instructions,
      difficulty: exercise.difficulty,
      isPublished: exercise.is_published,
      contentRevision: exercise.content_revision,
      courseName: course?.name ?? "Unassigned course",
      skillName: skill?.name ?? "Unknown skill",
      settings,
    },
    dictationItems,
    parts,
    items: structuredItems,
  };
}

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { publicationIssues } from "@/features/content/schemas";
import { itemAnswerKeySchema } from "@/features/exercises/contracts/schemas";
import { isKnownExerciseType } from "@/features/exercises/registry";
import { canStaffManageCourse } from "@/lib/auth/course-access";
import type { MediaObjectKey } from "@/lib/media/object-key";
import { headObject } from "@/lib/media/storage";
import type { Database } from "@/lib/supabase/database.types";

type Actor = { id: string; role: string };

async function publishDictationExercise(db: SupabaseClient<Database>, exerciseId: string, permissionStatus: string) {
  const snapshot = await db.rpc("dictation_publication_snapshot", { exercise_id: exerciseId });
  if (snapshot.error || !snapshot.data) {
    throw new Error("Content could not be checked. Please try again.");
  }

  const itemsResult = await db
    .from("exercise_items")
    .select("id, position, media_segment_id")
    .eq("exercise_id", exerciseId)
    .order("position");
  if (itemsResult.error) throw new Error("Items could not be loaded.");
  const items = itemsResult.data ?? [];

  const itemIds = items.map((item) => item.id);
  const keysResult = itemIds.length
    ? await db.from("answer_keys").select("exercise_item_id, answer, scoring_config").in("exercise_item_id", itemIds)
    : { data: [], error: null };
  if (keysResult.error) throw new Error("Transcripts could not be loaded.");

  const enrichedItems = items.map((item) => {
    const key = keysResult.data?.find((row) => row.exercise_item_id === item.id);
    const answer = key?.answer;
    const transcript =
      answer && typeof answer === "object" && !Array.isArray(answer) && typeof answer.transcript === "string"
        ? answer.transcript
        : "";
    return {
      position: item.position,
      transcript,
      hasAudio: Boolean(item.media_segment_id),
      scoringConfig: key?.scoring_config ?? null,
    };
  });

  const issues = publicationIssues({
    permissionStatus,
    items: enrichedItems.map((item) => ({
      position: item.position,
      transcript: item.transcript,
      hasAudio: item.hasAudio,
    })),
  });
  if (issues.length) throw new Error(issues.join(" "));

  const scoring = z.object({
    mode: z.literal("word_accuracy"),
    ignoreCase: z.boolean(),
    ignorePunctuation: z.boolean(),
  });
  if (enrichedItems.some((item) => !scoring.safeParse(item.scoringConfig).success)) {
    throw new Error("Every item needs valid scoring settings.");
  }

  const segmentIds = items.flatMap((item) => (item.media_segment_id ? [item.media_segment_id] : []));
  const segments = await db.from("media_segments").select("id, media_asset_id, start_ms, end_ms").in("id", segmentIds);
  if (segments.error || segments.data?.length !== new Set(segmentIds).size) {
    throw new Error("One or more audio segments are missing.");
  }

  const assetIds = [...new Set(segments.data.map((segment) => segment.media_asset_id))];
  const assets = await db.from("media_assets").select("id, object_key, upload_state, duration_ms").in("id", assetIds);
  if (assets.error || assets.data?.length !== assetIds.length) {
    throw new Error("One or more recordings are missing.");
  }

  for (const segment of segments.data) {
    const asset = assets.data.find((row) => row.id === segment.media_asset_id);
    if (
      !asset ||
      asset.upload_state !== "ready" ||
      segment.start_ms < 0 ||
      segment.end_ms <= segment.start_ms ||
      (asset.duration_ms !== null && segment.end_ms > asset.duration_ms)
    ) {
      throw new Error("Audio is not ready or segment bounds are invalid.");
    }
  }

  const objects = await Promise.all(assets.data.map((asset) => headObject(asset.object_key as MediaObjectKey)));
  if (objects.some((object) => !object || object.sizeBytes <= 0)) {
    throw new Error("A recording is missing from storage. Upload it again before publishing.");
  }

  const published = await db.rpc("publish_dictation_snapshot", {
    exercise_id: exerciseId,
    expected_snapshot: snapshot.data,
  });
  if (published.error || !published.data) {
    throw new Error("Content changed while it was being checked. Review it and publish again.");
  }
}

export async function publishExercise(
  db: SupabaseClient<Database>,
  exerciseId: string,
  actor: Actor,
): Promise<void> {
  const validId = z.uuid().parse(exerciseId);

  const exerciseResult = await db
    .from("exercises")
    .select("id, course_id, exercise_type, permission_status, is_published, created_by")
    .eq("id", validId)
    .maybeSingle();

  if (exerciseResult.error) throw new Error("Exercise could not be loaded.");
  const exercise = exerciseResult.data;
  if (!exercise || !(await canStaffManageCourse(actor, exercise.course_id, db))) {
    throw new Error("Exercise could not be found for your account.");
  }
  if (!isKnownExerciseType(exercise.exercise_type)) {
    throw new Error(`Unsupported exercise type "${exercise.exercise_type}".`);
  }

  if (exercise.exercise_type === "dictation") {
    await publishDictationExercise(db, validId, exercise.permission_status);
    return;
  }

  const snapshot = await db.rpc("exercise_publication_snapshot", { exercise_id: validId });
  if (snapshot.error || !snapshot.data) {
    throw new Error("Content could not be checked. Please try again.");
  }

  const issues: string[] = [];
  if (!["owned", "licensed", "permission-granted"].includes(exercise.permission_status)) {
    issues.push("Confirm content permission before publishing.");
  }

  const [partsResult, itemsResult, linksResult] = await Promise.all([
    db.from("exercise_parts").select("id, position").eq("exercise_id", validId).order("position"),
    db.from("exercise_items").select("id, part_id, position, item_kind").eq("exercise_id", validId).order("position"),
    db.from("exercise_media_links").select("id, media_asset_id, role").eq("exercise_id", validId),
  ]);

  if (partsResult.error || itemsResult.error || linksResult.error) {
    throw new Error("Exercise structure could not be verified.");
  }

  const parts = partsResult.data ?? [];
  const items = itemsResult.data ?? [];
  const links = linksResult.data ?? [];

  if (!parts.length) issues.push("Add at least one exercise part before publishing.");
  if (parts.some((part, index) => part.position !== index + 1)) {
    issues.push("Part positions must be consecutive, starting at 1.");
  }
  if (!items.length) issues.push("Add at least one exercise item before publishing.");
  if (items.some((item, index) => item.position !== index + 1)) {
    issues.push("Item positions must be consecutive, starting at 1.");
  }

  const keyedItemIds = items
    .filter((item) => item.item_kind === "question" || item.item_kind === "self_check")
    .map((item) => item.id);

  if (keyedItemIds.length > 0) {
    const keysResult = await db
      .from("answer_keys")
      .select("exercise_item_id, answer, scoring_config")
      .in("exercise_item_id", keyedItemIds);

    if (keysResult.error) throw new Error("Answer keys could not be verified.");
    const keyMap = new Map((keysResult.data ?? []).map((key) => [key.exercise_item_id, key]));

    for (const item of items) {
      if (item.item_kind !== "question" && item.item_kind !== "self_check") continue;
      const key = keyMap.get(item.id);
      const parsedKey = key
        ? itemAnswerKeySchema.safeParse({ answer: key.answer, scoringConfig: key.scoring_config })
        : null;
      if (!parsedKey?.success) {
        issues.push(`Item ${item.position} is missing a valid answer key.`);
      } else if (item.item_kind === "self_check" && parsedKey.data.scoringConfig.mode !== "self_check") {
        issues.push(`Self-check item ${item.position} must use self_check scoring.`);
      } else if (item.item_kind === "question" && parsedKey.data.scoringConfig.mode === "self_check") {
        issues.push(`Question item ${item.position} cannot use self_check scoring.`);
      }
    }
  }

  if (issues.length) {
    throw new Error(issues.join(" "));
  }

  if (links.length > 0) {
    const assetIds = [...new Set(links.map((link) => link.media_asset_id))];
    const assetsResult = await db
      .from("media_assets")
      .select("id, object_key, upload_state, asset_kind")
      .in("id", assetIds);
    if (assetsResult.error || assetsResult.data?.length !== assetIds.length) {
      throw new Error("One or more linked media assets are missing.");
    }

    const assetMap = new Map(assetsResult.data.map((asset) => [asset.id, asset]));
    for (const link of links) {
      const asset = assetMap.get(link.media_asset_id);
      const expectedKind = link.role === "part_audio" ? "audio" : "image";
      if (!asset || asset.upload_state !== "ready" || asset.asset_kind !== expectedKind) {
        throw new Error("Linked media is not ready or has an incompatible asset kind.");
      }
    }

    const objects = await Promise.all(
      assetsResult.data.map((asset) => headObject(asset.object_key as MediaObjectKey)),
    );
    if (objects.some((object) => !object || object.sizeBytes <= 0)) {
      throw new Error("A linked media file is missing from storage. Upload it again before publishing.");
    }
  }

  const published = await db.rpc("publish_exercise_snapshot", {
    exercise_id: validId,
    expected_snapshot: snapshot.data,
  });
  if (published.error || !published.data) {
    throw new Error("Content changed while it was being checked. Review it and publish again.");
  }
}

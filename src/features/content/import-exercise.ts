import type { SupabaseClient } from "@supabase/supabase-js";
import { importDictation, validateDictationImport } from "@/features/content/import-dictation";
import { structuredExerciseImportSchema } from "@/features/exercises/contracts/schemas";
import type { StructuredExerciseImport } from "@/features/exercises/contracts/types";
import { canStaffManageCourse } from "@/lib/auth/course-access";
import type { Database, Json } from "@/lib/supabase/database.types";

type Actor = { id: string; role: string };

export type ValidatedStructuredImport = {
  kind: "structured";
  input: StructuredExerciseImport;
  courseId: string;
  skillId: string;
  mediaLinks: Array<{
    media_asset_id: string;
    role: "part_audio" | "stimulus_image" | "option_image";
    slot_key: string;
    part_key: string | null;
    item_stable_key: string | null;
    alt_text: string | null;
  }>;
};

export type ValidatedExerciseImport =
  | ({ kind: "dictation" } & Awaited<ReturnType<typeof validateDictationImport>>)
  | ValidatedStructuredImport;

function collectMediaKeys(input: StructuredExerciseImport) {
  const audioKeys = new Set<string>();
  const imageKeys = new Set<string>();

  for (const part of input.parts) {
    if (part.audioObjectKey) audioKeys.add(part.audioObjectKey);
    if (part.imageObjectKey) imageKeys.add(part.imageObjectKey);
  }
  for (const item of input.items) {
    if (item.content.kind === "single_choice" || item.content.kind === "matching") {
      for (const option of item.content.options ?? []) {
        if (option.imageObjectKey) imageKeys.add(option.imageObjectKey);
      }
    }
  }

  return { audioKeys: [...audioKeys], imageKeys: [...imageKeys] };
}

function isDictationRaw(raw: unknown): boolean {
  return (
    typeof raw === "object" &&
    raw !== null &&
    "exerciseType" in raw &&
    (raw as { exerciseType?: unknown }).exerciseType === "dictation"
  );
}

export async function validateExerciseImport(
  db: SupabaseClient<Database>,
  raw: unknown,
  actor?: Actor,
): Promise<ValidatedExerciseImport> {
  if (actor && !["teacher", "admin"].includes(actor.role)) {
    throw new Error("Only teachers and administrators can import content.");
  }

  if (isDictationRaw(raw)) {
    const result = await validateDictationImport(db, raw, actor);
    return { kind: "dictation", ...result };
  }

  const input = structuredExerciseImportSchema.parse(raw);

  const [course, skill] = await Promise.all([
    db.from("courses").select("id, slug").eq("slug", input.courseSlug).maybeSingle(),
    db.from("skills").select("id").eq("code", input.skillCode).maybeSingle(),
  ]);
  if (course.error || skill.error) {
    throw new Error("Could not resolve the import references.");
  }
  if (!course.data || !skill.data) {
    throw new Error("The course and skill must exist before importing.");
  }
  if (actor && !(await canStaffManageCourse(actor, course.data.id, db))) {
    throw new Error("You are not assigned to this destination course.");
  }

  const link = await db
    .from("course_skills")
    .select("course_id")
    .eq("course_id", course.data.id)
    .eq("skill_id", skill.data.id)
    .maybeSingle();
  if (link.error || !link.data) {
    throw new Error("Assign this skill to the course before importing.");
  }

  const { audioKeys, imageKeys } = collectMediaKeys(input);
  const allKeys = [...new Set([...audioKeys, ...imageKeys])];
  const assetByKey = new Map<string, { id: string; assetKind: string }>();
  const coursePrefix = `courses/${course.data.slug}/`;

  if (allKeys.length > 0) {
    const assets = await db
      .from("media_assets")
      .select("id, object_key, upload_state, asset_kind, created_by")
      .in("object_key", allKeys);
    if (assets.error) {
      throw new Error("Could not verify media assets for this import.");
    }

    const rowsByKey = new Map((assets.data ?? []).map((row) => [row.object_key, row]));

    for (const key of audioKeys) {
      const row = rowsByKey.get(key);
      const matchesCourse = Boolean(row?.object_key?.startsWith(coursePrefix));
      if (
        !row ||
        row.upload_state !== "ready" ||
        row.asset_kind !== "audio" ||
        (actor && actor.role !== "admin" && row.created_by !== actor.id && !matchesCourse)
      ) {
        throw new Error(`Upload and finalize ready audio before importing (${key}).`);
      }
      assetByKey.set(key, { id: row.id, assetKind: row.asset_kind });
    }

    for (const key of imageKeys) {
      const row = rowsByKey.get(key);
      const matchesCourse = Boolean(row?.object_key?.startsWith(coursePrefix));
      if (
        !row ||
        row.upload_state !== "ready" ||
        row.asset_kind !== "image" ||
        (actor && actor.role !== "admin" && row.created_by !== actor.id && !matchesCourse)
      ) {
        throw new Error(`Upload and finalize ready image before importing (${key}).`);
      }
      assetByKey.set(key, { id: row.id, assetKind: row.asset_kind });
    }
  }

  const mediaLinks: ValidatedStructuredImport["mediaLinks"] = [];
  for (const part of input.parts) {
    if (part.audioObjectKey) {
      mediaLinks.push({
        media_asset_id: assetByKey.get(part.audioObjectKey)!.id,
        role: "part_audio",
        slot_key: "main",
        part_key: part.partKey,
        item_stable_key: null,
        alt_text: null,
      });
    }
    if (part.imageObjectKey) {
      mediaLinks.push({
        media_asset_id: assetByKey.get(part.imageObjectKey)!.id,
        role: "stimulus_image",
        slot_key: "main",
        part_key: part.partKey,
        item_stable_key: null,
        alt_text: part.imageAlt ?? null,
      });
    }
  }
  for (const item of input.items) {
    if (item.content.kind === "single_choice" || item.content.kind === "matching") {
      for (const option of item.content.options ?? []) {
        if (option.imageObjectKey) {
          mediaLinks.push({
            media_asset_id: assetByKey.get(option.imageObjectKey)!.id,
            role: "option_image",
            slot_key: option.id,
            part_key: null,
            item_stable_key: item.stableKey,
            alt_text: option.imageAlt ?? null,
          });
        }
      }
    }
  }

  return { kind: "structured", input, courseId: course.data.id, skillId: skill.data.id, mediaLinks };
}

export type ImportExerciseResult = {
  exerciseId: string;
  created: boolean;
  partCount: number;
  itemCount: number;
};

function stripObjectKeysFromContent(
  content: StructuredExerciseImport["items"][number]["content"],
): Json {
  if (content.kind === "single_choice" || content.kind === "matching") {
    return {
      ...content,
      options: content.options?.map(({ id, label, text, imageAlt }) => ({
        id,
        label,
        ...(text !== undefined ? { text } : {}),
        ...(imageAlt !== undefined ? { imageAlt } : {}),
      })),
    } as Json;
  }
  return content as Json;
}

export async function importExerciseDraft(
  db: SupabaseClient<Database>,
  raw: unknown,
  actor: Actor,
): Promise<ImportExerciseResult> {
  const validated = await validateExerciseImport(db, raw, actor);

  if (validated.kind === "dictation") {
    const exerciseId = await importDictation(db, raw, actor);
    return {
      exerciseId,
      created: true,
      partCount: 0,
      itemCount: validated.input.items.length,
    };
  }

  const { input, courseId, skillId, mediaLinks } = validated;

  const pExercise: Json = {
    slug: input.slug,
    title: input.title,
    exercise_type: input.exerciseType,
    instructions: input.instructions ?? null,
    difficulty: input.difficulty ?? null,
    settings: input.settings as Json,
    source_provider: input.source.provider,
    source_url: input.source.sourceUrl,
    permission_status: input.source.permissionStatus,
    content_version: input.contentVersion ?? null,
    attribution: input.source.attribution ?? null,
  };

  const pParts: Json = input.parts.map((part) => ({
    part_key: part.partKey,
    position: part.position,
    title: part.title,
    instructions: part.instructions ?? null,
    stimulus: part.stimulus as Json,
    metadata: part.metadata as Json,
  }));

  const pItems: Json = input.items.map((item) => ({
    stable_key: item.stableKey,
    part_key: item.partKey,
    position: item.position,
    item_kind: item.itemKind,
    prompt: item.prompt ?? null,
    content: stripObjectKeysFromContent(item.content),
    source_ref: (item.sourceRef ?? null) as Json,
    has_answer_key: Boolean(item.answerKey),
    answer: (item.answerKey?.answer ?? null) as Json,
    scoring_config: (item.answerKey?.scoringConfig ?? null) as Json,
  }));

  const rpc = await db.rpc("import_exercise_draft", {
    p_actor_id: actor.id,
    p_actor_role: actor.role,
    p_course_id: courseId,
    p_skill_id: skillId,
    p_exercise: pExercise,
    p_parts: pParts,
    p_items: pItems,
    p_media_links: mediaLinks as Json,
  });

  if (rpc.error || !rpc.data || typeof rpc.data !== "object" || Array.isArray(rpc.data)) {
    throw new Error(rpc.error?.message || "Could not import the exercise draft.");
  }

  const data = rpc.data as Record<string, unknown>;
  return {
    exerciseId: String(data.exerciseId),
    created: Boolean(data.created),
    partCount: Number(data.partCount ?? input.parts.length),
    itemCount: Number(data.itemCount ?? input.items.length),
  };
}

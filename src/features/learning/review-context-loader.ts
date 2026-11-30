import { itemContentSchema, partStimulusSchema } from "@/features/exercises/contracts/schemas";
import type { ReviewContext } from "@/features/learning/review-context";
import type { getSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";

type Db = ReturnType<typeof getSupabaseAdminClient>;

export const reviewItemColumns = "id, part_id, position, item_kind, prompt, content";
export const dictationReviewItemColumns = "id, position, prompt, media_segment_id";

type ReviewItem = {
  id: string;
  part_id: string | null;
  position: number;
  item_kind: string;
  prompt: string | null;
  content: Json;
};

type DictationReviewItem = Pick<ReviewItem, "id" | "position" | "prompt"> & { media_segment_id: string | null };

export async function loadDictationReviewContexts(db: Db, items: DictationReviewItem[]) {
  const segmentIds = [...new Set(items.flatMap((item) => item.media_segment_id ?? []))];
  const { data: segments, error } = segmentIds.length > 0
    ? await db.from("media_segments").select("id, media_asset_id, start_ms, end_ms").in("id", segmentIds)
    : { data: [], error: null };
  if (error) throw new Error("Could not read dictation segment context.");

  const byId = new Map(segments?.map((segment) => [segment.id, segment]));
  return new Map<string, ReviewContext>(items.map((item) => {
    const segment = item.media_segment_id ? byId.get(item.media_segment_id) : undefined;
    return [item.id, {
      position: item.position,
      prompt: item.prompt ?? null,
      ...(segment && { segment: { assetId: segment.media_asset_id, startMs: segment.start_ms, endMs: segment.end_ms } }),
    }];
  }));
}

export async function loadStructuredReviewContexts(db: Db, exerciseId: string, items: ReviewItem[], includeMedia = true) {
  const [parts, links] = await Promise.all([
    db.from("exercise_parts").select("id, title, instructions, stimulus").eq("exercise_id", exerciseId),
    includeMedia
      ? db.from("exercise_media_links")
        .select("part_id, exercise_item_id, media_asset_id, role, slot_key, alt_text").eq("exercise_id", exerciseId)
      : { data: [], error: null },
  ]);
  if (parts.error || links.error) throw new Error("Could not read exercise review context.");

  const partMap = new Map(parts.data?.map((part) => [part.id, part]));
  const mediaLinks = links.data ?? [];
  const savedParts = new Set<string>();
  const contexts = new Map<string, ReviewContext>();
  for (const item of items) {
    if (item.item_kind !== "question" && item.item_kind !== "self_check") continue;
    const parsed = itemContentSchema.safeParse(item.content);
    const content = parsed.success && "stem" in parsed.data ? parsed.data : undefined;
    const part = item.part_id ? partMap.get(item.part_id) : undefined;
    const authoredOptions = content && "options" in content ? content.options : undefined;
    const options = authoredOptions?.map(({ id, label, text, imageAlt, imageObjectKey }) => {
      const link = mediaLinks.find((link) => link.exercise_item_id === item.id && link.role === "option_image" && link.slot_key === id);
      return {
        id, label, text,
        ...((link || imageObjectKey) && { image: { assetId: link?.media_asset_id ?? null, alt: link?.alt_text ?? imageAlt ?? null } }),
      };
    });
    const context: ReviewContext = {
      position: item.position,
      prompt: item.prompt ?? null,
      partId: item.part_id ?? null,
      ...(content && { stem: content.stem }),
      ...(content && "sourceSentence" in content && { sourceSentence: content.sourceSentence }),
      ...(content && "guidance" in content && { guidance: content.guidance }),
      ...(options && { options }),
    };
    // The stimulus is shared by the section. Persist it once, on the first question.
    if (part && !savedParts.has(part.id)) {
      savedParts.add(part.id);
      const stimulus = partStimulusSchema.safeParse(part.stimulus).data;
      const partAudio = mediaLinks.find((link) => link.part_id === part.id && link.role === "part_audio");
      const partImage = mediaLinks.find((link) => link.part_id === part.id && link.role === "stimulus_image");
      context.part = {
        title: part.title,
        instructions: part.instructions,
        stimulus,
        ...(partAudio && { audio: { assetId: partAudio.media_asset_id, alt: partAudio.alt_text } }),
        ...(partImage && { image: { assetId: partImage.media_asset_id, alt: partImage.alt_text } }),
      };
    }
    contexts.set(item.id, context);
  }
  return contexts;
}

export async function loadLegacyReviewContexts(db: Db, exerciseId: string, exerciseType: string, attemptId: string, userId: string) {
  if (exerciseType === "dictation") {
    const { data: items } = await db.from("exercise_items").select("id, position, prompt").eq("exercise_id", exerciseId);
    return new Map<string, ReviewContext>(items?.map((item) => [item.id, { position: item.position, prompt: item.prompt }]));
  }
  const items = await db.from("exercise_items")
    .select(reviewItemColumns).eq("exercise_id", exerciseId).order("position").order("id");
  if (items.error || !items.data) return new Map<string, ReviewContext>();
  if (exerciseType === "vocab_deck") {
    const { data: round } = await db.from("vocab_game_sessions")
      .select("game_mode, prompt_item_ids, option_mappings").eq("attempt_id", attemptId)
      .eq("user_id", userId).eq("exercise_id", exerciseId).maybeSingle();
    const cards = new Map(items.data.flatMap((item) => {
      const parsed = itemContentSchema.safeParse(item.content);
      return parsed.success && parsed.data.kind === "study_card" ? [[item.id, parsed.data] as const] : [];
    }));
    const contexts = new Map<string, ReviewContext>();
    round?.prompt_item_ids.forEach((id, index) => {
      const card = cards.get(id);
      if (!card) return;
      const typeWord = round.game_mode === "type_word";
      const mappings = round.option_mappings;
      const options = mappings && typeof mappings === "object" && !Array.isArray(mappings) ? mappings[id] : null;
      contexts.set(id, {
        position: index + 1,
        prompt: typeWord ? "Type the English word" : "Choose the meaning",
        stem: typeWord ? card.meaningVi : card.headword,
        guidance: card.partOfSpeech,
        options: options && typeof options === "object" && !Array.isArray(options)
          ? Object.entries(options).flatMap(([optionId, cardId]) => {
            const optionCard = typeof cardId === "string" ? cards.get(cardId) : undefined;
            return optionCard ? [{ id: optionId, label: optionCard.meaningVi }] : [];
          })
          : undefined,
      });
    });
    return contexts;
  }
  // Media attachments can change independently of the exercise's content revision.
  return loadStructuredReviewContexts(db, exerciseId, items.data, false).catch(() => new Map<string, ReviewContext>());
}

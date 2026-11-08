"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireRole } from "@/lib/auth/require-role";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { exerciseEditor, managedExercise } from "@/features/content/queries";
import { courseSchema, exerciseSchema, itemSchema, publicationIssues } from "@/features/content/schemas";
import { headObject } from "@/lib/media/storage";
import type { MediaObjectKey } from "@/lib/media/object-key";

export type ContentFormState = {error?: string; success?: string};
function value(data: FormData, name: string) { return String(data.get(name) ?? ""); }
function refresh() { revalidatePath("/teacher", "layout"); revalidatePath("/dashboard"); revalidatePath("/learn", "layout"); }
function failed(error: unknown): ContentFormState { return {error: error instanceof z.ZodError ? error.issues.map(issue => issue.message).join(" ") : error instanceof Error ? error.message : "Could not save. Please try again."}; }
function assertDraft(published: boolean) { if (published) throw new Error("Unpublish this exercise before editing its content."); }

export async function saveExercise(_previous: ContentFormState, data: FormData): Promise<ContentFormState> {
  const profile = await requireRole("teacher", "admin");
  let id = value(data, "id");
  try {
    const input = exerciseSchema.parse({id: id || undefined, skillId: value(data,"skillId"), slug: value(data,"slug"), title: value(data,"title"), instructions: value(data,"instructions"), difficulty: value(data,"difficulty"), provider: value(data,"provider"), sourceUrl: value(data,"sourceUrl"), permissionStatus: value(data,"permissionStatus")});
    const db = getSupabaseAdminClient();
    if (input.id) assertDraft((await managedExercise(input.id)).exercise.is_published);
    const row = {skill_id: input.skillId, slug: input.slug, title: input.title, instructions: input.instructions || null, difficulty: input.difficulty || null, source_provider: input.provider, source_url: input.sourceUrl || null, permission_status: input.permissionStatus, exercise_type: "dictation", is_published: false};
    const result = input.id ? await db.from("exercises").update(row).eq("id", input.id).select("id").single() : await db.from("exercises").insert({...row, created_by: profile.id}).select("id").single();
    if (result.error || !result.data) throw new Error(result.error?.code === "23505" ? "This slug is already used by another dictation exercise in this skill." : "The exercise could not be saved.");
    id = result.data.id;
  } catch (error) { return failed(error); }
  refresh(); redirect(`/teacher/exercises/${id}?saved=1`);
}
export async function saveItem(_previous: ContentFormState, data: FormData): Promise<ContentFormState> {
  await requireRole("teacher", "admin");
  try {
    const input = itemSchema.parse({exerciseId: value(data,"exerciseId"), id: value(data,"id") || undefined, position: value(data,"position"), prompt: value(data,"prompt"), transcript: value(data,"transcript")});
    const {db, exercise, items} = await exerciseEditor(input.exerciseId);
    assertDraft(exercise.is_published);
    const existing = input.id ? items.find(item => item.id === input.id) : undefined;
    if (input.id && !existing) throw new Error("Item does not belong to this exercise.");
    if (existing && existing.transcript !== input.transcript) {
      const used = await db.from("attempt_answers").select("id", {count:"exact", head: true}).eq("exercise_item_id", existing.id);
      if (used.error) throw new Error("Could not check saved attempts.");
      if (used.count) throw new Error("This transcript has saved answers. Create a new exercise to change the grading key.");
    }
    const item = input.id ? await db.from("exercise_items").update({position: input.position, prompt: input.prompt || null}).eq("id", input.id).eq("exercise_id", input.exerciseId).select("id").single() : await db.from("exercise_items").insert({exercise_id: input.exerciseId, position: input.position, prompt: input.prompt || null, content: {}}).select("id").single();
    if (item.error || !item.data) throw new Error(item.error?.code === "23505" ? "An item already uses this position." : "Item could not be saved.");
    const key = await db.from("answer_keys").upsert({exercise_item_id: item.data.id, answer: {transcript: input.transcript}, scoring_config: existing?.scoringConfig ?? {mode:"word_accuracy", ignoreCase:true, ignorePunctuation:true}}, {onConflict:"exercise_item_id"});
    if (key.error) throw new Error("Item saved, but its transcript could not be saved. Please save the item again.");
    refresh(); return {success: "Item saved. Attach audio before publishing."};
  } catch (error) { return failed(error); }
}
export async function setPublication(_previous: ContentFormState, data: FormData): Promise<ContentFormState> {
  await requireRole("teacher", "admin");
  try {
    const id = z.uuid().parse(value(data,"id"));
    const publish = z.enum(["publish", "unpublish"]).parse(value(data,"intent")) === "publish";
    const authorized = await managedExercise(id);
    const snapshot = publish ? await authorized.db.rpc("dictation_publication_snapshot", {exercise_id: id}) : null;
    if (publish && (snapshot?.error || !snapshot?.data)) throw new Error("Content could not be checked. Please try again.");
    const {db, exercise, items} = await exerciseEditor(id);
    if (publish) {
      const issues = publicationIssues({permissionStatus: exercise.permission_status, items: items.map(item => ({position: item.position, transcript: item.transcript, hasAudio: !!item.media_segment_id}))});
      if (issues.length) throw new Error(issues.join(" "));
      const scoring = z.object({mode: z.literal("word_accuracy"), ignoreCase: z.boolean(), ignorePunctuation: z.boolean()});
      if (items.some(item => !scoring.safeParse(item.scoringConfig).success)) throw new Error("Every item needs valid scoring settings.");
      const segmentIds = items.flatMap(item => item.media_segment_id ? [item.media_segment_id] : []);
      const segments = await db.from("media_segments").select("id, media_asset_id, start_ms, end_ms").in("id", segmentIds);
      if (segments.error || segments.data?.length !== new Set(segmentIds).size) throw new Error("One or more audio segments are missing.");
      const assetIds = [...new Set(segments.data.map(segment => segment.media_asset_id))];
      const assets = await db.from("media_assets").select("id, object_key, upload_state, duration_ms").in("id", assetIds);
      if (assets.error || assets.data?.length !== assetIds.length) throw new Error("One or more recordings are missing.");
      for (const segment of segments.data) {
        const asset = assets.data.find(row => row.id === segment.media_asset_id);
        if (!asset || asset.upload_state !== "ready" || segment.start_ms < 0 || segment.end_ms <= segment.start_ms || (asset.duration_ms !== null && segment.end_ms > asset.duration_ms)) throw new Error("Audio is not ready or segment bounds are invalid.");
      }
      const objects = await Promise.all(assets.data.map(asset => headObject(asset.object_key as MediaObjectKey)));
      if (objects.some(object => !object || object.sizeBytes <= 0)) throw new Error("A recording is missing from storage. Upload it again before publishing.");
    }
    if (publish && snapshot?.data) {
      const result = await db.rpc("publish_dictation_snapshot", {exercise_id: id, expected_snapshot: snapshot.data});
      if (result.error || !result.data) throw new Error("Content changed while it was being checked. Review it and publish again.");
    } else {
      const result = await db.from("exercises").update({is_published: false}).eq("id", id);
      if (result.error) throw new Error("Publication could not be updated.");
    }
    refresh(); return {success: publish ? "Published. Students can now practice this exercise." : "Unpublished. You can now edit the draft."};
  } catch (error) { return failed(error); }
}
export async function saveCourse(_previous: ContentFormState, data: FormData): Promise<ContentFormState> {
  await requireRole("teacher", "admin");
  try {
    const input = courseSchema.parse({id: value(data,"id") || undefined, slug: value(data,"slug"), name: value(data,"name"), level: value(data,"level"), description: value(data,"description"), skillIds: data.getAll("skillIds"), published: data.get("published") === "on"});
    const db = getSupabaseAdminClient();
    const row = {slug: input.slug, name: input.name, level: input.level || null, description: input.description || null, is_published: input.published};
    const result = input.id ? await db.from("courses").update(row).eq("id", input.id).select("id").single() : await db.from("courses").insert(row).select("id").single();
    if (result.error || !result.data) throw new Error("Course could not be saved. Check that its slug is unique.");
    const id = result.data.id;
    if (input.skillIds.length) {
      const added = await db.from("course_skills").upsert(input.skillIds.map(skillId => ({course_id: id, skill_id: skillId})), {onConflict:"course_id,skill_id"});
      if (added.error) throw new Error("Course saved, but skills could not be assigned.");
    }
    const links = await db.from("course_skills").select("skill_id").eq("course_id",id);
    if (links.error) throw new Error("Course saved, but skills could not be loaded.");
    const removed = (links.data ?? []).filter(link => !input.skillIds.includes(link.skill_id)).map(link => link.skill_id);
    if (removed.length) {
      const deleted = await db.from("course_skills").delete().eq("course_id", id).in("skill_id",removed);
      if (deleted.error) throw new Error("Course saved, but skills could not be removed.");
    }
    refresh(); return {success: "Course saved."};
  } catch(error) { return failed(error); }
}

export async function importContent(_previous: ContentFormState, data: FormData): Promise<ContentFormState> {
  const profile = await requireRole("teacher", "admin");
  let id: string;
  try {
    const raw = value(data,"json");
    if (raw.length > 1000000) throw new Error("The import is too large. Use at most 1 MB of JSON.");
    let input: unknown;
    try { input = JSON.parse(raw); } catch { throw new Error("Enter valid JSON."); }
    const {importDictation} = await import("@/features/content/import-dictation");
    id = await importDictation(getSupabaseAdminClient(), input, profile);
  } catch(error) { return failed(error); }
  refresh(); redirect(`/teacher/exercises/${id}`);
}

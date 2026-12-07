"use server";

import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { canStaffManageCourse } from "@/lib/auth/course-access";
import { requireRole } from "@/lib/auth/require-role";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { exerciseEditor, managedExercise } from "@/features/content/queries";
import { courseSchema, exerciseSchema, itemSchema } from "@/features/content/schemas";

export type ContentFormState = { error?: string; success?: string };
function value(data: FormData, name: string) {
  return String(data.get(name) ?? "");
}
function refresh() {
  revalidatePath("/teacher", "layout");
  revalidatePath("/admin", "layout");
  revalidatePath("/dashboard");
  revalidatePath("/learn", "layout");
}
function failed(error: unknown): ContentFormState {
  return {
    error:
      error instanceof z.ZodError
        ? error.issues.map((issue) => issue.message).join(" ")
        : error instanceof Error
          ? error.message
          : "Could not save. Please try again.",
  };
}
function assertDraft(published: boolean) {
  if (published) throw new Error("Unpublish this exercise before editing its content.");
}

export async function saveExercise(_previous: ContentFormState, data: FormData): Promise<ContentFormState> {
  const profile = await requireRole("teacher", "admin");
  let id = value(data, "id");
  try {
    const input = exerciseSchema.parse({
      id: id || undefined,
      courseId: value(data, "courseId"),
      skillId: value(data, "skillId"),
      slug: value(data, "slug"),
      title: value(data, "title"),
      instructions: value(data, "instructions"),
      difficulty: value(data, "difficulty"),
      provider: value(data, "provider"),
      sourceUrl: value(data, "sourceUrl"),
      permissionStatus: value(data, "permissionStatus"),
    });
    const db = getSupabaseAdminClient();
    if (!(await canStaffManageCourse(profile, input.courseId, db))) {
      throw new Error("You are not assigned to this destination course.");
    }
    const skillLink = await db
      .from("course_skills")
      .select("course_id")
      .eq("course_id", input.courseId)
      .eq("skill_id", input.skillId)
      .maybeSingle();
    if (skillLink.error || !skillLink.data) {
      throw new Error("Assign this skill to the destination course first.");
    }

    if (input.id) assertDraft((await managedExercise(input.id)).exercise.is_published);

    // Never overwrite created_by on an existing exercise so original creator attribution is preserved.
    const row = {
      course_id: input.courseId,
      skill_id: input.skillId,
      slug: input.slug,
      title: input.title,
      instructions: input.instructions || null,
      difficulty: input.difficulty || null,
      source_provider: input.provider,
      source_url: input.sourceUrl || null,
      permission_status: input.permissionStatus,
      exercise_type: "dictation",
      is_published: false,
    };

    const result = input.id
      ? await db.from("exercises").update(row).eq("id", input.id).select("id").single()
      : await db.from("exercises").insert({ ...row, created_by: profile.id }).select("id").single();

    if (result.error || !result.data) {
      throw new Error(
        result.error?.code === "23505"
          ? "This slug is already used by another dictation exercise in this course and skill."
          : "The exercise could not be saved.",
      );
    }
    id = result.data.id;
  } catch (error) {
    return failed(error);
  }
  refresh();
  redirect(`/teacher/exercises/${id}?saved=1`);
}

export async function saveItem(_previous: ContentFormState, data: FormData): Promise<ContentFormState> {
  await requireRole("teacher", "admin");
  try {
    const input = itemSchema.parse({
      exerciseId: value(data, "exerciseId"),
      id: value(data, "id") || undefined,
      position: value(data, "position"),
      prompt: value(data, "prompt"),
      transcript: value(data, "transcript"),
    });
    const { db, exercise, items } = await exerciseEditor(input.exerciseId);
    assertDraft(exercise.is_published);
    const existing = input.id ? items.find((item) => item.id === input.id) : undefined;
    if (input.id && !existing) throw new Error("Item does not belong to this exercise.");
    if (existing && existing.transcript !== input.transcript) {
      const used = await db
        .from("attempt_answers")
        .select("id", { count: "exact", head: true })
        .eq("exercise_item_id", existing.id);
      if (used.error) throw new Error("Could not check saved attempts.");
      if (used.count) {
        throw new Error("This transcript has saved answers. Create a new exercise to change the grading key.");
      }
    }
    const item = input.id
      ? await db
          .from("exercise_items")
          .update({ position: input.position, prompt: input.prompt || null })
          .eq("id", input.id)
          .eq("exercise_id", input.exerciseId)
          .select("id")
          .single()
      : await db
          .from("exercise_items")
          .insert({
            exercise_id: input.exerciseId,
            position: input.position,
            prompt: input.prompt || null,
            content: {},
          })
          .select("id")
          .single();
    if (item.error || !item.data) {
      throw new Error(
        item.error?.code === "23505" ? "An item already uses this position." : "Item could not be saved.",
      );
    }
    const key = await db.from("answer_keys").upsert(
      {
        exercise_item_id: item.data.id,
        answer: { transcript: input.transcript },
        scoring_config: existing?.scoringConfig ?? {
          mode: "word_accuracy",
          ignoreCase: true,
          ignorePunctuation: true,
        },
      },
      { onConflict: "exercise_item_id" },
    );
    if (key.error) {
      throw new Error("Item saved, but its transcript could not be saved. Please save the item again.");
    }
    refresh();
    return { success: "Item saved. Attach audio before publishing." };
  } catch (error) {
    return failed(error);
  }
}

export async function setStudyPublication(_previous: ContentFormState, data: FormData): Promise<ContentFormState> {
  await requireRole("teacher", "admin");
  try {
    const id = z.uuid().parse(value(data, "id"));
    const revision = z.coerce.number().int().positive().parse(value(data, "revision"));
    const enable = z.enum(["enable", "pause"]).parse(value(data, "intent")) === "enable";
    if (enable && data.get("permission") !== "on") {
      return { error: "Confirm permission to share this transcript with enrolled learners." };
    }
    const { db, exercise, items } = await exerciseEditor(id);
    if (exercise.exercise_type !== "dictation" || !exercise.is_published || exercise.content_revision !== revision) {
      return { error: "Reload the published dictation before changing its study transcript." };
    }
    const { error } = await db.rpc("publish_dictation_study", {
      p_exercise_id: id,
      p_content_revision: revision,
      p_enabled: enable,
      p_lines: enable ? items.map(item => ({ position: item.position, study_text: item.transcript })) : [],
    });
    if (error) return { error: "Could not update the study transcript. Check content permission and the current revision." };
    refresh();
    return { success: enable ? "Study transcript published." : "Study preview paused." };
  } catch (error) {
    unstable_rethrow(error);
    return failed(error);
  }
}

export async function setPublication(_previous: ContentFormState, data: FormData): Promise<ContentFormState> {
  await requireRole("teacher", "admin");
  try {
    const id = z.uuid().parse(value(data, "id"));
    const publish = z.enum(["publish", "unpublish"]).parse(value(data, "intent")) === "publish";
    const authorized = await managedExercise(id);
    if (publish) {
      const { publishExercise } = await import("@/features/content/publish-exercise");
      await publishExercise(authorized.db, id, authorized.profile);
    } else {
      const result = await authorized.db.from("exercises").update({ is_published: false }).eq("id", id);
      if (result.error) throw new Error("Publication could not be updated.");
    }
    refresh();
    return {
      success: publish
        ? "Published. Enrolled students can now practice this exercise."
        : "Unpublished. You can now edit the draft.",
    };
  } catch (error) {
    return failed(error);
  }
}

export async function saveCourse(_previous: ContentFormState, data: FormData): Promise<ContentFormState> {
  await requireRole("admin");
  try {
    const input = courseSchema.parse({
      id: value(data, "id") || undefined,
      slug: value(data, "slug"),
      name: value(data, "name"),
      level: value(data, "level"),
      description: value(data, "description"),
      skillIds: data.getAll("skillIds"),
      published: data.get("published") === "on",
    });
    const db = getSupabaseAdminClient();
    const row = {
      slug: input.slug,
      name: input.name,
      level: input.level || null,
      description: input.description || null,
      is_published: input.published,
    };
    const result = input.id
      ? await db.from("courses").update(row).eq("id", input.id).select("id").single()
      : await db.from("courses").insert(row).select("id").single();
    if (result.error || !result.data) {
      throw new Error("Course could not be saved. Check that its slug is unique.");
    }
    const id = result.data.id;
    if (input.skillIds.length) {
      const added = await db
        .from("course_skills")
        .upsert(input.skillIds.map((skillId) => ({ course_id: id, skill_id: skillId })), {
          onConflict: "course_id,skill_id",
        });
      if (added.error) throw new Error("Course saved, but skills could not be assigned.");
    }
    const links = await db.from("course_skills").select("skill_id").eq("course_id", id);
    if (links.error) throw new Error("Course saved, but skills could not be loaded.");
    const removed = (links.data ?? [])
      .filter((link) => !input.skillIds.includes(link.skill_id))
      .map((link) => link.skill_id);
    if (removed.length) {
      const deleted = await db.from("course_skills").delete().eq("course_id", id).in("skill_id", removed);
      if (deleted.error) throw new Error("Course saved, but skills could not be removed.");
    }
    refresh();
    return { success: "Course saved." };
  } catch (error) {
    return failed(error);
  }
}

export async function importContent(_previous: ContentFormState, data: FormData): Promise<ContentFormState> {
  const profile = await requireRole("teacher", "admin");
  let id: string;
  try {
    const raw = value(data, "json");
    if (raw.length > 1000000) throw new Error("The import is too large. Use at most 1 MB of JSON.");
    let input: unknown;
    try {
      input = JSON.parse(raw);
    } catch {
      throw new Error("Enter valid JSON.");
    }
    const { importExerciseDraft } = await import("@/features/content/import-exercise");
    const imported = await importExerciseDraft(getSupabaseAdminClient(), input, profile);
    id = imported.exerciseId;
  } catch (error) {
    return failed(error);
  }
  refresh();
  redirect(`/teacher/exercises/${id}`);
}

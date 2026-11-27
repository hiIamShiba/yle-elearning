"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { CLASSROOM_SUPPORTED_EXERCISE_TYPES } from "@/features/exercises/registry";
import { requireRole } from "@/lib/auth/require-role";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export type ClassroomFormState = { error?: string; success?: string };
const uuid = z.uuid();
const field = (data: FormData, name: string) => String(data.get(name) ?? "");

export async function createGroup(_state: ClassroomFormState, data: FormData): Promise<ClassroomFormState> {
  const profile = await requireRole("teacher", "admin");
  const name = z.string().trim().min(1).max(100).safeParse(field(data, "name"));
  if (!name.success) return { error: "Enter a group name of up to 100 characters." };
  const db = await getSupabaseServerClient();
  const result = await db.from("classroom_groups").insert({ name: name.data, teacher_id: profile.id }).select("id").single();
  if (result.error || !result.data) return { error: "Could not create the group. Please try again." };
  revalidatePath("/teacher/groups");
  redirect(`/teacher/groups/${result.data.id}`);
}

export async function addMember(_state: ClassroomFormState, data: FormData): Promise<ClassroomFormState> {
  await requireRole("teacher", "admin");
  const parsed = z.object({ groupId: uuid, email: z.email().max(254) }).safeParse({ groupId: field(data, "groupId"), email: field(data, "email").trim() });
  if (!parsed.success) return { error: "Enter a valid student email address." };
  const db = await getSupabaseServerClient();
  const result = await db.rpc("add_classroom_member", { p_group_id: parsed.data.groupId, p_student_email: parsed.data.email });
  if (result.error || !result.data) return { error: "Could not add this student. Check the address and try again." };
  revalidatePath(`/teacher/groups/${parsed.data.groupId}`);
  revalidatePath("/dashboard");
  return { success: "Student added to the group." };
}

export async function createAssignment(_state: ClassroomFormState, data: FormData): Promise<ClassroomFormState> {
  const profile = await requireRole("teacher", "admin");
  const parsed = z.object({ groupId: uuid, exerciseId: uuid }).safeParse({ groupId: field(data, "groupId"), exerciseId: field(data, "exerciseId") });
  if (!parsed.success) return { error: "Choose a published dictation exercise." };
  const db = await getSupabaseServerClient();
  const [group, exercise] = await Promise.all([
    db.from("classroom_groups").select("id").eq("id", parsed.data.groupId).eq("teacher_id", profile.id).maybeSingle(),
    db.from("exercises").select("id").eq("id", parsed.data.exerciseId).in("exercise_type", [...CLASSROOM_SUPPORTED_EXERCISE_TYPES]).eq("is_published", true).in("permission_status", ["owned", "licensed", "permission-granted"]).maybeSingle(),
  ]);
  if (group.error || !group.data || exercise.error || !exercise.data) return { error: "Group or published exercise could not be found." };
  const result = await db.from("classroom_assignments").insert({ group_id: parsed.data.groupId, exercise_id: parsed.data.exerciseId }).select("id").single();
  if (result.error || !result.data) return { error: "Could not create the assignment. Please try again." };
  revalidatePath(`/teacher/groups/${parsed.data.groupId}`);
  revalidatePath("/dashboard");
  redirect(`/teacher/assignments/${result.data.id}`);
}

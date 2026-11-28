"use server";

import { revalidatePath } from "next/cache";
import { createReportSchema, updateReportStatusSchema } from "@/features/reports/schemas";
import { requireRole } from "@/lib/auth/require-role";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export type ReportActionState = {
  error?: string;
  success?: string;
  reportId?: string;
};

export async function createExerciseReportAction(
  _prev: ReportActionState,
  formData: FormData,
): Promise<ReportActionState> {
  const adminProfile = await requireRole("admin");
  const rawKey = String(formData.get("requestKey") ?? "").trim();

  const parsed = createReportSchema.safeParse({
    exerciseId: formData.get("exerciseId"),
    recipientId: formData.get("recipientId"),
    reason: formData.get("reason"),
    ...(rawKey ? { requestKey: rawKey } : {}),
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check the report fields and try again." };
  }

  const admin = getSupabaseAdminClient();

  if (parsed.data.requestKey) {
    const { data: existing } = await admin
      .from("exercise_reports")
      .select("id")
      .eq("request_key", parsed.data.requestKey)
      .maybeSingle();
    if (existing) {
      return {
        success: "Report already delivered to the teacher's inbox.",
        reportId: existing.id,
      };
    }
  }

  const [{ data: exercise }, { data: recipient }] = await Promise.all([
    admin.from("exercises").select("id, course_id").eq("id", parsed.data.exerciseId).maybeSingle(),
    admin.from("profiles").select("id, role").eq("id", parsed.data.recipientId).maybeSingle(),
  ]);

  if (!exercise) return { error: "Exercise not found." };
  if (!recipient || recipient.role !== "teacher") {
    return { error: "Recipient must be a teacher account." };
  }

  const { data: inserted, error } = await admin
    .from("exercise_reports")
    .insert({
      exercise_id: exercise.id,
      course_id: exercise.course_id,
      sender_id: adminProfile.id,
      recipient_id: recipient.id,
      reason: parsed.data.reason,
      status: "open",
      ...(parsed.data.requestKey ? { request_key: parsed.data.requestKey } : {}),
    })
    .select("id")
    .single();

  if (error || !inserted) {
    if (error?.code === "23505" && parsed.data.requestKey) {
      const { data: existing } = await admin
        .from("exercise_reports")
        .select("id")
        .eq("request_key", parsed.data.requestKey)
        .maybeSingle();
      if (existing) {
        return {
          success: "Report already delivered to the teacher's inbox.",
          reportId: existing.id,
        };
      }
    }
    return { error: "Could not send exercise report." };
  }

  revalidatePath("/teacher/reports");
  revalidatePath("/admin/reports");
  revalidatePath(`/teacher/exercises/${exercise.id}`);
  return {
    success: "Report sent to the teacher's inbox.",
    reportId: inserted.id,
  };
}

export async function updateReportStatusAction(
  _prev: ReportActionState,
  formData: FormData,
): Promise<ReportActionState> {
  await requireRole("teacher", "admin");

  const rawNote = String(formData.get("resolutionNote") ?? "").trim();
  const parsed = updateReportStatusSchema.safeParse({
    reportId: formData.get("reportId"),
    status: formData.get("status"),
    ...(rawNote ? { resolutionNote: rawNote } : {}),
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid report update." };
  }

  const session = await getSupabaseServerClient();
  const nowIso = new Date().toISOString();
  const updateFields =
    parsed.data.status === "acknowledged"
      ? { status: "acknowledged", acknowledged_at: nowIso }
      : {
          status: "resolved",
          resolved_at: nowIso,
          ...(parsed.data.resolutionNote ? { resolution_note: parsed.data.resolutionNote } : {}),
        };

  const { data, error } = await session
    .from("exercise_reports")
    .update(updateFields)
    .eq("id", parsed.data.reportId)
    .select("id, status")
    .maybeSingle();

  if (error || !data) {
    return { error: error?.message || "Could not update this report." };
  }

  revalidatePath("/teacher/reports");
  revalidatePath(`/teacher/reports/${parsed.data.reportId}`);
  revalidatePath("/admin/reports");
  revalidatePath("/admin");
  return {
    success:
      data.status === "acknowledged" ? "Report marked as acknowledged." : "Report marked as resolved.",
    reportId: data.id,
  };
}

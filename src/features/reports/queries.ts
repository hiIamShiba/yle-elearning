import "server-only";

import { notFound } from "next/navigation";
import { z } from "zod";
import { canStaffManageCourse } from "@/lib/auth/course-access";
import { requireRole } from "@/lib/auth/require-role";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export type ReportCandidateTeacher = {
  id: string;
  displayName: string;
  email: string;
  assignedToCourse: boolean;
};

async function emailMapByIds(
  admin: ReturnType<typeof getSupabaseAdminClient>,
  userIds: string[],
): Promise<Map<string, string>> {
  const wanted = new Set(userIds.filter(Boolean));
  const map = new Map<string, string>();
  if (!wanted.size) return map;
  let page = 1;
  for (;;) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) break;
    for (const user of data.users) {
      if (wanted.has(user.id) && user.email) {
        map.set(user.id, user.email);
      }
    }
    if (data.users.length < 1000 || map.size === wanted.size) break;
    page += 1;
  }
  return map;
}

export async function resolveReportTarget(exerciseId: string) {
  await requireRole("admin");
  const admin = getSupabaseAdminClient();

  const { data: exercise, error: exError } = await admin
    .from("exercises")
    .select("id, title, course_id, created_by")
    .eq("id", exerciseId)
    .maybeSingle();
  if (exError || !exercise) notFound();

  const [teachersRes, courseTeachersRes] = await Promise.all([
    admin.from("profiles").select("id, role, display_name").eq("role", "teacher").order("display_name"),
    exercise.course_id
      ? admin.from("teacher_courses").select("teacher_id").eq("course_id", exercise.course_id)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (teachersRes.error || courseTeachersRes.error) {
    throw new Error("Teacher recipients could not be loaded.");
  }

  const teachers = teachersRes.data ?? [];
  const assignedSet = new Set((courseTeachersRes.data ?? []).map((row) => row.teacher_id));
  const emails = await emailMapByIds(
    admin,
    teachers.map((t) => t.id),
  );

  const candidates: ReportCandidateTeacher[] = teachers
    .map((t) => ({
      id: t.id,
      displayName: t.display_name?.trim() || emails.get(t.id) || "Teacher",
      email: emails.get(t.id) ?? "",
      assignedToCourse: assignedSet.has(t.id),
    }))
    .sort((a, b) => Number(b.assignedToCourse) - Number(a.assignedToCourse));

  let defaultRecipientId: string | null = null;
  let attributionReason = "No teacher creator on record — choose a responsible teacher.";
  if (exercise.created_by) {
    const creatorTeacher = candidates.find((c) => c.id === exercise.created_by);
    if (creatorTeacher) {
      defaultRecipientId = creatorTeacher.id;
      attributionReason = `Attributed to creator (${creatorTeacher.displayName}).`;
    } else {
      attributionReason = "Created by an admin or import operator — choose a responsible teacher.";
    }
  }

  return {
    exercise,
    defaultRecipientId,
    requiresExplicitSelection: !defaultRecipientId,
    attributionReason,
    candidates,
  };
}

export async function listExerciseReportsForAdmin(exerciseId: string) {
  await requireRole("admin");
  const admin = getSupabaseAdminClient();
  const { data: reports, error } = await admin
    .from("exercise_reports")
    .select("id, recipient_id, sender_id, reason, status, resolution_note, created_at, acknowledged_at, resolved_at")
    .eq("exercise_id", exerciseId)
    .order("created_at", { ascending: false });

  if (error) throw new Error("Reports could not be loaded.");
  const rows = reports ?? [];
  const userIds = [
    ...new Set(rows.flatMap((r) => [r.recipient_id, r.sender_id].filter((id): id is string => Boolean(id)))),
  ];
  const [profilesRes, emails] = await Promise.all([
    userIds.length ? admin.from("profiles").select("id, display_name").in("id", userIds) : { data: [], error: null },
    emailMapByIds(admin, userIds),
  ]);
  const nameById = new Map(
    (profilesRes.data ?? []).map((p) => [p.id, p.display_name?.trim() || emails.get(p.id) || "Staff"]),
  );

  return rows.map((row) => ({
    ...row,
    recipientName: nameById.get(row.recipient_id) ?? emails.get(row.recipient_id) ?? "Teacher",
    senderName: row.sender_id ? (nameById.get(row.sender_id) ?? emails.get(row.sender_id) ?? "Admin") : "Admin",
  }));
}

export async function listInboxReports() {
  const profile = await requireRole("teacher", "admin");
  const session = await getSupabaseServerClient();
  const admin = getSupabaseAdminClient();

  const { data: reports, error } = await session
    .from("exercise_reports")
    .select(
      "id, exercise_id, course_id, sender_id, recipient_id, reason, status, created_at, acknowledged_at, resolved_at",
    )
    .order("created_at", { ascending: false });

  if (error) throw new Error("Reports could not be loaded.");
  const rows = reports ?? [];
  if (!rows.length) return { profile, reports: [] };

  const exerciseIds = [...new Set(rows.map((r) => r.exercise_id))];
  const courseIds = [...new Set(rows.map((r) => r.course_id).filter((id): id is string => Boolean(id)))];
  const userIds = [
    ...new Set(rows.flatMap((r) => [r.sender_id, r.recipient_id].filter((id): id is string => Boolean(id)))),
  ];

  const [exercisesRes, coursesRes, profilesRes, emails] = await Promise.all([
    admin.from("exercises").select("id, title, exercise_type").in("id", exerciseIds),
    courseIds.length ? admin.from("courses").select("id, name").in("id", courseIds) : { data: [], error: null },
    userIds.length ? admin.from("profiles").select("id, display_name").in("id", userIds) : { data: [], error: null },
    emailMapByIds(admin, userIds),
  ]);

  const exerciseMap = new Map((exercisesRes.data ?? []).map((e) => [e.id, e]));
  const courseMap = new Map((coursesRes.data ?? []).map((c) => [c.id, c.name]));
  const nameMap = new Map(
    (profilesRes.data ?? []).map((p) => [p.id, p.display_name?.trim() || emails.get(p.id) || "Staff"]),
  );

  return {
    profile,
    reports: rows.map((row) => ({
      ...row,
      exerciseTitle: exerciseMap.get(row.exercise_id)?.title ?? "Exercise",
      courseName: row.course_id ? (courseMap.get(row.course_id) ?? "Course") : "Course",
      senderName: row.sender_id ? (nameMap.get(row.sender_id) ?? emails.get(row.sender_id) ?? "Admin") : "Admin",
      recipientName: nameMap.get(row.recipient_id) ?? emails.get(row.recipient_id) ?? "Teacher",
    })),
  };
}

export async function getReportDetail(reportId: string) {
  const profile = await requireRole("teacher", "admin");
  if (!z.uuid().safeParse(reportId).success) notFound();

  const session = await getSupabaseServerClient();
  const { data: report, error } = await session
    .from("exercise_reports")
    .select(
      "id, exercise_id, course_id, sender_id, recipient_id, reason, status, resolution_note, created_at, acknowledged_at, resolved_at",
    )
    .eq("id", reportId)
    .maybeSingle();

  if (error || !report) notFound();

  const admin = getSupabaseAdminClient();
  const userIds = [report.sender_id, report.recipient_id].filter((id): id is string => Boolean(id));
  const [exerciseRes, courseRes, profilesRes, emails, canEditExercise] = await Promise.all([
    admin.from("exercises").select("id, title, exercise_type, is_published").eq("id", report.exercise_id).maybeSingle(),
    report.course_id
      ? admin.from("courses").select("id, name").eq("id", report.course_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    userIds.length ? admin.from("profiles").select("id, display_name").in("id", userIds) : { data: [], error: null },
    emailMapByIds(admin, userIds),
    canStaffManageCourse(profile, report.course_id, admin),
  ]);

  const nameMap = new Map(
    (profilesRes.data ?? []).map((p) => [p.id, p.display_name?.trim() || emails.get(p.id) || "Staff"]),
  );

  return {
    profile,
    report,
    exercise: exerciseRes.data,
    courseName: courseRes.data?.name ?? "Course",
    senderName: report.sender_id ? (nameMap.get(report.sender_id) ?? emails.get(report.sender_id) ?? "Admin") : "Admin",
    recipientName: nameMap.get(report.recipient_id) ?? emails.get(report.recipient_id) ?? "Teacher",
    canEditExercise,
  };
}

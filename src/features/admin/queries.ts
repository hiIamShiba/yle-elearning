import "server-only";

import { notFound } from "next/navigation";
import { z } from "zod";
import { requireRole } from "@/lib/auth/require-role";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

async function listAuthEmailsById(admin: ReturnType<typeof getSupabaseAdminClient>): Promise<Map<string, string>> {
  const emailById = new Map<string, string>();
  let page = 1;
  for (;;) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) break;
    for (const user of data.users) {
      if (user.email) emailById.set(user.id, user.email);
    }
    if (data.users.length < 1000) break;
    page += 1;
  }
  return emailById;
}

export async function listAdminCourses() {
  await requireRole("admin");
  const admin = getSupabaseAdminClient();

  const [coursesRes, skillsRes, linksRes, teacherCoursesRes, enrollmentsRes, exercisesRes] =
    await Promise.all([
      admin.from("courses").select("id, slug, name, level, description, is_published").order("name"),
      admin.from("skills").select("id, code, name").order("name"),
      admin.from("course_skills").select("course_id, skill_id"),
      admin.from("teacher_courses").select("course_id, teacher_id"),
      admin.from("enrollments").select("course_id, user_id, status").eq("status", "active"),
      admin.from("exercises").select("id, course_id"),
    ]);

  for (const res of [coursesRes, skillsRes, linksRes, teacherCoursesRes, enrollmentsRes, exercisesRes]) {
    if (res.error) throw new Error("Courses could not be loaded.");
  }

  return {
    courses: coursesRes.data ?? [],
    skills: skillsRes.data ?? [],
    links: linksRes.data ?? [],
    teacherCourses: teacherCoursesRes.data ?? [],
    enrollments: enrollmentsRes.data ?? [],
    exercises: exercisesRes.data ?? [],
  };
}

export async function loadCourseRoster(courseId: string) {
  await requireRole("admin");
  if (!z.uuid().safeParse(courseId).success) notFound();

  const admin = getSupabaseAdminClient();
  const [courseRes, allCoursesRes, teacherLinksRes, enrollmentsRes, profilesRes, emailById] =
    await Promise.all([
      admin
        .from("courses")
        .select("id, slug, name, level, description, is_published")
        .eq("id", courseId)
        .maybeSingle(),
      admin.from("courses").select("id, slug, name, is_published").order("name"),
      admin.from("teacher_courses").select("id, teacher_id, created_at").eq("course_id", courseId),
      admin
        .from("enrollments")
        .select("id, user_id, status, created_at")
        .eq("course_id", courseId)
        .eq("status", "active"),
      admin.from("profiles").select("id, role, display_name").order("display_name"),
      listAuthEmailsById(admin),
    ]);

  if (courseRes.error || allCoursesRes.error || teacherLinksRes.error || enrollmentsRes.error || profilesRes.error) {
    throw new Error("Course roster could not be loaded.");
  }
  if (!courseRes.data) notFound();

  const profiles = profilesRes.data ?? [];
  const profileById = new Map(profiles.map((p) => [p.id, p]));

  const assignedTeacherIds = new Set((teacherLinksRes.data ?? []).map((link) => link.teacher_id));
  const enrolledStudentIds = new Set((enrollmentsRes.data ?? []).map((enr) => enr.user_id));

  const formatUser = (id: string) => {
    const profile = profileById.get(id);
    const email = emailById.get(id) ?? "";
    const displayName = profile?.display_name?.trim() || email || id;
    return { id, displayName, email, role: profile?.role ?? "student" };
  };

  const assignedTeachers = (teacherLinksRes.data ?? []).map((link) => formatUser(link.teacher_id));
  const availableTeachers = profiles
    .filter((p) => p.role === "teacher" && !assignedTeacherIds.has(p.id))
    .map((p) => formatUser(p.id));

  const enrolledStudents = (enrollmentsRes.data ?? []).map((enr) => formatUser(enr.user_id));
  const availableStudents = profiles
    .filter((p) => p.role === "student" && !enrolledStudentIds.has(p.id))
    .map((p) => formatUser(p.id));

  return {
    course: courseRes.data,
    allCourses: allCoursesRes.data ?? [],
    assignedTeachers,
    availableTeachers,
    enrolledStudents,
    availableStudents,
  };
}

"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import {
  assignTeacherSchema,
  enrollStudentSchema,
  provisionStudentSchema,
  retryEnrollmentSchema,
} from "@/features/admin/schemas";
import { requireRole } from "@/lib/auth/require-role";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

export type AdminRosterState = {
  error?: string;
  success?: string;
  partial?: {
    userId: string;
    email: string;
    enrolledCourseIds: string[];
    failedCourseIds: string[];
    temporaryPassword?: string;
    onboardingLink?: string | null;
  };
  provisioned?: {
    userId: string;
    email: string;
    reusedAccount: boolean;
    temporaryPassword?: string;
    onboardingLink?: string | null;
    enrolledCourseIds: string[];
  };
};

function generateTemporaryPassword(): string {
  return `${randomBytes(9).toString("base64url")}A1!`;
}

function revalidateAdminAndLearner(courseIds: string[] = []) {
  revalidatePath("/admin", "layout");
  revalidatePath("/teacher", "layout");
  revalidatePath("/dashboard");
  revalidatePath("/learn", "layout");
  for (const id of courseIds) {
    revalidatePath(`/admin/courses/${id}`);
  }
}

async function findAuthUserByEmail(
  admin: ReturnType<typeof getSupabaseAdminClient>,
  email: string,
) {
  const normalized = email.trim().toLowerCase();
  let page = 1;
  for (;;) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    const match = data.users.find((user) => user.email?.toLowerCase() === normalized);
    if (match) return match;
    if (data.users.length < 1000) return null;
    page += 1;
  }
}

export async function assignTeacherAction(
  _prev: AdminRosterState,
  formData: FormData,
): Promise<AdminRosterState> {
  const adminProfile = await requireRole("admin");
  const parsed = assignTeacherSchema.safeParse({
    courseId: formData.get("courseId"),
    teacherId: formData.get("teacherId"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid teacher assignment." };

  const admin = getSupabaseAdminClient();
  const [{ data: course }, { data: teacher }] = await Promise.all([
    admin.from("courses").select("id").eq("id", parsed.data.courseId).maybeSingle(),
    admin.from("profiles").select("id, role").eq("id", parsed.data.teacherId).maybeSingle(),
  ]);

  if (!course) return { error: "Course not found." };
  if (!teacher || teacher.role !== "teacher") {
    return { error: "Only teacher accounts can be assigned to a course." };
  }

  const { error } = await admin.from("teacher_courses").upsert(
    {
      course_id: parsed.data.courseId,
      teacher_id: parsed.data.teacherId,
      assigned_by: adminProfile.id,
    },
    { onConflict: "teacher_id,course_id" },
  );
  if (error) return { error: "Could not assign teacher to this course." };

  revalidateAdminAndLearner([parsed.data.courseId]);
  return { success: "Teacher assigned to course." };
}

export async function removeTeacherAction(
  _prev: AdminRosterState,
  formData: FormData,
): Promise<AdminRosterState> {
  await requireRole("admin");
  const parsed = assignTeacherSchema.safeParse({
    courseId: formData.get("courseId"),
    teacherId: formData.get("teacherId"),
  });
  if (!parsed.success) return { error: "Invalid teacher removal request." };

  const admin = getSupabaseAdminClient();
  const { error } = await admin
    .from("teacher_courses")
    .delete()
    .eq("course_id", parsed.data.courseId)
    .eq("teacher_id", parsed.data.teacherId);
  if (error) return { error: "Could not remove teacher from this course." };

  revalidateAdminAndLearner([parsed.data.courseId]);
  return { success: "Teacher removed from course." };
}

export async function enrollStudentAction(
  _prev: AdminRosterState,
  formData: FormData,
): Promise<AdminRosterState> {
  await requireRole("admin");
  const parsed = enrollStudentSchema.safeParse({
    courseId: formData.get("courseId"),
    studentId: formData.get("studentId"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid enrollment request." };

  const admin = getSupabaseAdminClient();
  const [{ data: course }, { data: student }] = await Promise.all([
    admin.from("courses").select("id").eq("id", parsed.data.courseId).maybeSingle(),
    admin.from("profiles").select("id, role").eq("id", parsed.data.studentId).maybeSingle(),
  ]);

  if (!course) return { error: "Course not found." };
  if (!student || student.role !== "student") {
    return { error: "Only student accounts can be enrolled via course rosters." };
  }

  const { error } = await admin.from("enrollments").upsert(
    {
      course_id: parsed.data.courseId,
      user_id: parsed.data.studentId,
      status: "active",
    },
    { onConflict: "user_id,course_id" },
  );
  if (error) return { error: "Could not enroll student in this course." };

  revalidateAdminAndLearner([parsed.data.courseId]);
  return { success: "Student enrolled in course." };
}

export async function removeStudentAction(
  _prev: AdminRosterState,
  formData: FormData,
): Promise<AdminRosterState> {
  await requireRole("admin");
  const parsed = enrollStudentSchema.safeParse({
    courseId: formData.get("courseId"),
    studentId: formData.get("studentId"),
  });
  if (!parsed.success) return { error: "Invalid unenrollment request." };

  const admin = getSupabaseAdminClient();
  const { error } = await admin
    .from("enrollments")
    .delete()
    .eq("course_id", parsed.data.courseId)
    .eq("user_id", parsed.data.studentId);
  if (error) return { error: "Could not remove student enrollment." };

  revalidateAdminAndLearner([parsed.data.courseId]);
  return { success: "Student removed from course." };
}

export async function provisionStudentAction(
  _prev: AdminRosterState,
  formData: FormData,
): Promise<AdminRosterState> {
  await requireRole("admin");

  const rawPassword = String(formData.get("password") ?? "").trim();
  const parsed = provisionStudentSchema.safeParse({
    email: formData.get("email"),
    displayName: formData.get("displayName"),
    ...(rawPassword ? { password: rawPassword } : {}),
    courseIds: [...new Set(formData.getAll("courseIds").map((entry) => String(entry)))],
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check the student details and try again." };
  }

  const admin = getSupabaseAdminClient();
  const normalizedEmail = parsed.data.email.trim().toLowerCase();

  const { data: validCourses, error: coursesError } = await admin
    .from("courses")
    .select("id")
    .in("id", parsed.data.courseIds);
  if (coursesError || (validCourses ?? []).length !== parsed.data.courseIds.length) {
    return { error: "One or more selected courses do not exist." };
  }

  let userId: string | null = null;
  let reusedAccount = false;
  let temporaryPassword: string | undefined;

  try {
    const existing = await findAuthUserByEmail(admin, normalizedEmail);
    if (existing) {
      const { data: profile } = await admin
        .from("profiles")
        .select("id, role, display_name")
        .eq("id", existing.id)
        .maybeSingle();

      if (!profile || profile.role !== "student") {
        return {
          error: "An account with this email already exists with a staff role and cannot be modified here.",
        };
      }
      userId = profile.id;
      reusedAccount = true;
      if (!profile.display_name?.trim()) {
        await admin.from("profiles").update({ display_name: parsed.data.displayName }).eq("id", userId);
      }
    } else {
      temporaryPassword = parsed.data.password ?? generateTemporaryPassword();
      const created = await admin.auth.admin.createUser({
        email: normalizedEmail,
        password: temporaryPassword,
        email_confirm: true,
      });

      if (created.error || !created.data.user) {
        // Handle concurrent provisioning race cleanly
        if (created.error && /already|registered|exists/i.test(created.error.message)) {
          const raced = await findAuthUserByEmail(admin, normalizedEmail);
          if (raced) {
            const { data: racedProfile } = await admin
              .from("profiles")
              .select("id, role")
              .eq("id", raced.id)
              .maybeSingle();
            if (!racedProfile || racedProfile.role !== "student") {
              return {
                error: "An account with this email already exists with a staff role and cannot be modified here.",
              };
            }
            userId = racedProfile.id;
            reusedAccount = true;
            temporaryPassword = undefined;
          }
        }
        if (!userId) {
          return { error: created.error?.message ?? "Could not create the student account." };
        }
      } else {
        userId = created.data.user.id;
        await admin
          .from("profiles")
          .update({ display_name: parsed.data.displayName })
          .eq("id", userId);
      }
    }
  } catch {
    return { error: "Could not verify or create the student account." };
  }

  let onboardingLink: string | null = null;
  if (!reusedAccount) {
    try {
      const linkRes = await admin.auth.admin.generateLink({
        type: "recovery",
        email: normalizedEmail,
      });
      onboardingLink = linkRes.data?.properties?.action_link ?? null;
    } catch {
      onboardingLink = null;
    }
  }

  const enrolledCourseIds: string[] = [];
  const failedCourseIds: string[] = [];

  for (const courseId of parsed.data.courseIds) {
    const { error } = await admin.from("enrollments").upsert(
      { user_id: userId, course_id: courseId, status: "active" },
      { onConflict: "user_id,course_id" },
    );
    if (error) failedCourseIds.push(courseId);
    else enrolledCourseIds.push(courseId);
  }

  revalidateAdminAndLearner(enrolledCourseIds);

  if (failedCourseIds.length > 0) {
    return {
      error: "Account created, but some course enrollments failed. Retry the remaining courses below.",
      partial: {
        userId,
        email: normalizedEmail,
        enrolledCourseIds,
        failedCourseIds,
        temporaryPassword,
        onboardingLink,
      },
    };
  }

  return {
    success: reusedAccount
      ? `Existing student ${normalizedEmail} enrolled in ${enrolledCourseIds.length} course(s).`
      : `Student account ${normalizedEmail} created and enrolled in ${enrolledCourseIds.length} course(s).`,
    provisioned: {
      userId,
      email: normalizedEmail,
      reusedAccount,
      temporaryPassword,
      onboardingLink,
      enrolledCourseIds,
    },
  };
}

export async function retryStudentEnrollmentsAction(
  _prev: AdminRosterState,
  formData: FormData,
): Promise<AdminRosterState> {
  await requireRole("admin");

  const rawEmail = String(formData.get("email") ?? "").trim();
  const parsed = retryEnrollmentSchema.safeParse({
    userId: formData.get("userId"),
    ...(rawEmail ? { email: rawEmail } : {}),
    courseIds: [...new Set(formData.getAll("courseIds").map((entry) => String(entry)))],
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid retry request." };
  }

  const admin = getSupabaseAdminClient();
  const { data: profile } = await admin
    .from("profiles")
    .select("id, role")
    .eq("id", parsed.data.userId)
    .maybeSingle();

  if (!profile || profile.role !== "student") {
    return { error: "Target account is not a student." };
  }

  const enrolledCourseIds: string[] = [];
  const failedCourseIds: string[] = [];
  for (const courseId of parsed.data.courseIds) {
    const { error } = await admin.from("enrollments").upsert(
      { user_id: parsed.data.userId, course_id: courseId, status: "active" },
      { onConflict: "user_id,course_id" },
    );
    if (error) failedCourseIds.push(courseId);
    else enrolledCourseIds.push(courseId);
  }

  revalidateAdminAndLearner(enrolledCourseIds);

  if (failedCourseIds.length > 0) {
    return {
      error: "Some enrollments still failed. Please retry.",
      partial: {
        userId: parsed.data.userId,
        email: parsed.data.email ?? "",
        enrolledCourseIds,
        failedCourseIds,
      },
    };
  }

  return {
    success: `Enrolled student in ${enrolledCourseIds.length} remaining course(s).`,
  };
}

import { z } from "zod";

export const assignTeacherSchema = z.object({
  courseId: z.uuid(),
  teacherId: z.uuid("Choose a teacher account."),
});

export const enrollStudentSchema = z.object({
  courseId: z.uuid(),
  studentId: z.uuid("Choose a student account."),
});

export const provisionStudentSchema = z.object({
  email: z.string().trim().min(1, "Email is required.").email("Enter a valid email address.").max(254),
  displayName: z.string().trim().min(1, "Display name is required.").max(60),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters.")
    .max(72, "Password must be 72 characters or fewer.")
    .optional(),
  courseIds: z.array(z.uuid()).min(1, "Select at least one course."),
});

export const retryEnrollmentSchema = z.object({
  userId: z.uuid(),
  email: z.string().trim().email("Enter a valid email address.").max(254).optional(),
  courseIds: z.array(z.uuid()).min(1, "Select at least one remaining course."),
});

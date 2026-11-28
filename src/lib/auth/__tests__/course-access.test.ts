import { describe, expect, it, vi } from "vitest";
import {
  canLearnerAccessCourse,
  canStaffManageCourse,
  canTeacherViewStudentInCourse,
  getAuthorizedCourseIds,
} from "@/lib/auth/course-access";

function mockDb(handlers: Record<string, (filters: Record<string, unknown>) => unknown>) {
  return {
    from: (table: string) => {
      const filters: Record<string, unknown> = {};
      const chain = {
        select: () => chain,
        eq: (col: string, val: unknown) => {
          filters[col] = val;
          return chain;
        },
        in: (col: string, val: unknown) => {
          filters[col] = val;
          return chain;
        },
        limit: () => chain,
        maybeSingle: async () => ({ data: handlers[table]?.(filters) ?? null, error: null }),
        then: (resolve: (val: unknown) => void) =>
          Promise.resolve({ data: handlers[table]?.(filters) ?? [], error: null }).then(resolve),
      };
      return chain;
    },
  } as unknown as Parameters<typeof getAuthorizedCourseIds>[1];
}

describe("course-access helpers", () => {
  it("lists authorized course IDs by role", async () => {
    const db = mockDb({
      courses: () => [{ id: "c1" }, { id: "c2" }],
      teacher_courses: () => [{ course_id: "c1" }],
      enrollments: () => [{ course_id: "c2" }],
    });

    expect(await getAuthorizedCourseIds({ id: "a1", role: "admin" }, db)).toEqual(["c1", "c2"]);
    expect(await getAuthorizedCourseIds({ id: "t1", role: "teacher" }, db)).toEqual(["c1"]);
    expect(await getAuthorizedCourseIds({ id: "s1", role: "student" }, db)).toEqual(["c2"]);
    expect(await getAuthorizedCourseIds({ id: "x1", role: "guest" }, db)).toEqual([]);
  });

  it("checks staff management and learner access", async () => {
    const db = mockDb({
      teacher_courses: (f) => (f.teacher_id === "t1" && f.course_id === "c1" ? { id: "tc1" } : null),
      enrollments: (f) =>
        f.user_id === "s1" && f.course_id === "c1" && f.status === "active" ? { id: "e1" } : null,
    });

    expect(await canStaffManageCourse({ id: "a1", role: "admin" }, "c2", db)).toBe(true);
    expect(await canStaffManageCourse({ id: "t1", role: "teacher" }, "c1", db)).toBe(true);
    expect(await canStaffManageCourse({ id: "t1", role: "teacher" }, "c2", db)).toBe(false);
    expect(await canStaffManageCourse({ id: "s1", role: "student" }, "c1", db)).toBe(false);

    expect(await canLearnerAccessCourse({ id: "t1", role: "teacher" }, "c1", false, db)).toBe(true);
    expect(await canLearnerAccessCourse({ id: "s1", role: "student" }, "c1", true, db)).toBe(true);
    expect(await canLearnerAccessCourse({ id: "s1", role: "student" }, "c1", false, db)).toBe(false);
    expect(await canLearnerAccessCourse({ id: "s1", role: "student" }, "c2", true, db)).toBe(false);
  });

  it("requires both course assignment and group membership for teacher result inspection", async () => {
    const db = mockDb({
      teacher_courses: (f) => (f.teacher_id === "t1" && f.course_id === "c1" ? { id: "tc1" } : null),
      classroom_groups: (f) => (f.teacher_id === "t1" && f.course_id === "c1" ? [{ id: "g1" }] : []),
      classroom_members: (f) => (f.student_id === "s1" ? { group_id: "g1" } : null),
    });

    expect(await canTeacherViewStudentInCourse({ id: "t1", role: "teacher" }, "s1", "c1", db)).toBe(true);
    expect(await canTeacherViewStudentInCourse({ id: "t1", role: "teacher" }, "s2", "c1", db)).toBe(false);
    expect(await canTeacherViewStudentInCourse({ id: "t1", role: "teacher" }, "s1", "c2", db)).toBe(false);
    expect(await canTeacherViewStudentInCourse({ id: "a1", role: "admin" }, "s2", "c2", db)).toBe(true);
    vi.restoreAllMocks();
  });
});

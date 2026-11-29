import { beforeEach, describe, expect, it, vi } from "vitest";

const requireRoleMock = vi.hoisted(() => vi.fn());
const getSupabaseAdminClientMock = vi.hoisted(() => vi.fn());
const revalidatePathMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth/require-role", () => ({ requireRole: requireRoleMock }));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdminClient: getSupabaseAdminClientMock }));
vi.mock("next/cache", () => ({ revalidatePath: revalidatePathMock }));

import {
  assignTeacherAction,
  enrollStudentAction,
  provisionStudentAction,
  removeStudentAction,
  removeTeacherAction,
  retryStudentEnrollmentsAction,
} from "@/features/admin/actions";

const ADMIN_ID = "11111111-1111-4111-8111-111111111111";
const COURSE_A = "22222222-2222-4222-8222-222222222222";
const COURSE_B = "33333333-3333-4333-8333-333333333333";
const TEACHER_ID = "44444444-4444-4444-8444-444444444444";
const STUDENT_ID = "55555555-5555-4555-8555-555555555555";
const CREATED_ID = "66666666-6666-4666-8666-666666666666";

type Row = Record<string, unknown>;

function makeAdminClient(opts?: {
  courses?: Row[];
  profiles?: Row[];
  authUsers?: Array<{ id: string; email?: string }>;
  createUserResult?: { data: { user: { id: string } | null }; error: { message: string } | null };
  failEnrollmentCourseIds?: string[];
  failTeacherUpsert?: boolean;
  failDelete?: boolean;
  generateLinkError?: boolean;
}) {
  const tables: Record<string, Row[]> = {
    courses: opts?.courses ?? [{ id: COURSE_A }, { id: COURSE_B }],
    profiles: opts?.profiles ?? [
      { id: TEACHER_ID, role: "teacher", display_name: "Teacher A" },
      { id: STUDENT_ID, role: "student", display_name: "Student A" },
    ],
    teacher_courses: [],
    enrollments: [],
  };
  const authUsers = opts?.authUsers ?? [];
  const writes: Array<{ table: string; op: string; payload: unknown }> = [];

  const db = {
    auth: {
      admin: {
        listUsers: vi.fn(async () => ({ data: { users: authUsers }, error: null })),
        createUser: vi.fn(async () => {
          if (opts?.createUserResult) return opts.createUserResult;
          return { data: { user: { id: CREATED_ID } }, error: null };
        }),
        generateLink: vi.fn(async () => {
          if (opts?.generateLinkError) throw new Error("link failed");
          return { data: { properties: { action_link: "https://example.test/recover" } }, error: null };
        }),
      },
    },
    from(table: string) {
      let rows = [...(tables[table] ?? [])];
      let op = "select";
      let payload: unknown = null;
      const filters: Array<[string, unknown]> = [];

      const builder = {
        select() {
          return builder;
        },
        eq(col: string, val: unknown) {
          filters.push([col, val]);
          rows = rows.filter((r) => r[col] === val);
          return builder;
        },
        in(col: string, vals: unknown[]) {
          rows = rows.filter((r) => vals.includes(r[col]));
          return builder;
        },
        upsert(val: unknown) {
          op = "upsert";
          payload = val;
          writes.push({ table, op, payload: val });
          return builder;
        },
        update(val: unknown) {
          op = "update";
          payload = val;
          writes.push({ table, op, payload: val });
          return builder;
        },
        delete() {
          op = "delete";
          writes.push({ table, op, payload: filters });
          return builder;
        },
        maybeSingle() {
          return Promise.resolve({ data: rows[0] ?? null, error: null });
        },
        then(resolve: (value: unknown) => unknown) {
          if (op === "upsert" && table === "enrollments") {
            const cid = (payload as Row).course_id as string;
            if (opts?.failEnrollmentCourseIds?.includes(cid)) {
              return Promise.resolve({ data: null, error: { message: "enroll failed" } }).then(resolve);
            }
          }
          if (op === "upsert" && table === "teacher_courses" && opts?.failTeacherUpsert) {
            return Promise.resolve({ data: null, error: { message: "upsert failed" } }).then(resolve);
          }
          if (op === "delete" && opts?.failDelete) {
            return Promise.resolve({ data: null, error: { message: "delete failed" } }).then(resolve);
          }
          return Promise.resolve({ data: rows, error: null }).then(resolve);
        },
      };
      return builder;
    },
  };

  return { db, writes, tables };
}

function fd(entries: Array<[string, string]>): FormData {
  const form = new FormData();
  for (const [k, v] of entries) form.append(k, v);
  return form;
}

describe("admin roster & provisioning actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireRoleMock.mockResolvedValue({ id: ADMIN_ID, role: "admin" });
  });

  it("enforces requireRole('admin') before touching the admin client for every action", async () => {
    requireRoleMock.mockRejectedValue(new Error("FORBIDDEN"));

    for (const action of [
      assignTeacherAction,
      removeTeacherAction,
      enrollStudentAction,
      removeStudentAction,
      provisionStudentAction,
      retryStudentEnrollmentsAction,
    ]) {
      await expect(action({}, new FormData())).rejects.toThrow("FORBIDDEN");
      expect(requireRoleMock).toHaveBeenCalledWith("admin");
    }
    expect(getSupabaseAdminClientMock).not.toHaveBeenCalled();
  });

  it("assigns and removes teachers while rejecting non-teacher profiles", async () => {
    const { db, writes } = makeAdminClient();
    getSupabaseAdminClientMock.mockReturnValue(db);

    const badRole = await assignTeacherAction(
      {},
      fd([
        ["courseId", COURSE_A],
        ["teacherId", STUDENT_ID],
      ]),
    );
    expect(badRole).toEqual({ error: "Only teacher accounts can be assigned to a course." });

    const okAssign = await assignTeacherAction(
      {},
      fd([
        ["courseId", COURSE_A],
        ["teacherId", TEACHER_ID],
      ]),
    );
    expect(okAssign).toEqual({ success: "Teacher assigned to course." });
    expect(writes).toContainEqual({
      table: "teacher_courses",
      op: "upsert",
      payload: { course_id: COURSE_A, teacher_id: TEACHER_ID, assigned_by: ADMIN_ID },
    });

    const okRemove = await removeTeacherAction(
      {},
      fd([
        ["courseId", COURSE_A],
        ["teacherId", TEACHER_ID],
      ]),
    );
    expect(okRemove).toEqual({ success: "Teacher removed from course." });
  });

  it("enrolls and removes students while rejecting non-student profiles", async () => {
    const { db } = makeAdminClient();
    getSupabaseAdminClientMock.mockReturnValue(db);

    const badRole = await enrollStudentAction(
      {},
      fd([
        ["courseId", COURSE_A],
        ["studentId", TEACHER_ID],
      ]),
    );
    expect(badRole).toEqual({ error: "Only student accounts can be enrolled via course rosters." });

    const okEnroll = await enrollStudentAction(
      {},
      fd([
        ["courseId", COURSE_A],
        ["studentId", STUDENT_ID],
      ]),
    );
    expect(okEnroll).toEqual({ success: "Student enrolled in course." });

    const okRemove = await removeStudentAction(
      {},
      fd([
        ["courseId", COURSE_A],
        ["studentId", STUDENT_ID],
      ]),
    );
    expect(okRemove).toEqual({ success: "Student removed from course." });
  });

  it("provisions a new student into multiple courses and returns onboarding details", async () => {
    const { db, writes } = makeAdminClient();
    getSupabaseAdminClientMock.mockReturnValue(db);

    const res = await provisionStudentAction(
      {},
      fd([
        ["email", "New.Student@Example.com"],
        ["displayName", "New Student"],
        ["password", "valid-password-1"],
        ["courseIds", COURSE_A],
        ["courseIds", COURSE_B],
        ["courseIds", COURSE_A],
      ]),
    );

    expect(res.success).toBe("Student account new.student@example.com created and enrolled in 2 course(s).");
    expect(res.provisioned).toEqual({
      userId: CREATED_ID,
      email: "new.student@example.com",
      reusedAccount: false,
      temporaryPassword: "valid-password-1",
      onboardingLink: "https://example.test/recover",
      enrolledCourseIds: [COURSE_A, COURSE_B],
    });
    expect(writes.filter((w) => w.table === "enrollments" && w.op === "upsert")).toHaveLength(2);
  });

  it("reuses an existing student account, refuses existing staff accounts, and handles createUser races", async () => {
    const existingStudentDb = makeAdminClient({
      authUsers: [{ id: STUDENT_ID, email: "student@example.com" }],
      profiles: [{ id: STUDENT_ID, role: "student", display_name: "" }],
    });
    getSupabaseAdminClientMock.mockReturnValue(existingStudentDb.db);

    const reused = await provisionStudentAction(
      {},
      fd([
        ["email", "student@example.com"],
        ["displayName", "Updated Name"],
        ["courseIds", COURSE_A],
      ]),
    );
    expect(reused.provisioned?.reusedAccount).toBe(true);
    expect(reused.provisioned?.userId).toBe(STUDENT_ID);
    expect(existingStudentDb.db.auth.admin.createUser).not.toHaveBeenCalled();

    const staffDb = makeAdminClient({
      authUsers: [{ id: TEACHER_ID, email: "teacher@example.com" }],
    });
    getSupabaseAdminClientMock.mockReturnValue(staffDb.db);
    const staffRefused = await provisionStudentAction(
      {},
      fd([
        ["email", "teacher@example.com"],
        ["displayName", "Teacher"],
        ["courseIds", COURSE_A],
      ]),
    );
    expect(staffRefused.error).toMatch(/staff role/i);

    const raceDb = makeAdminClient({
      authUsers: [],
      createUserResult: { data: { user: null }, error: { message: "User already registered" } },
    });
    raceDb.db.auth.admin.listUsers
      .mockResolvedValueOnce({ data: { users: [] }, error: null })
      .mockResolvedValueOnce({
        data: { users: [{ id: STUDENT_ID, email: "race@example.com" }] },
        error: null,
      });
    getSupabaseAdminClientMock.mockReturnValue(raceDb.db);
    const raced = await provisionStudentAction(
      {},
      fd([
        ["email", "race@example.com"],
        ["displayName", "Race Student"],
        ["courseIds", COURSE_A],
      ]),
    );
    expect(raced.provisioned?.reusedAccount).toBe(true);
    expect(raced.provisioned?.userId).toBe(STUDENT_ID);
  });

  it("returns partial recovery state when some enrollments fail and validates email on retry", async () => {
    const partialDb = makeAdminClient({ failEnrollmentCourseIds: [COURSE_B] });
    getSupabaseAdminClientMock.mockReturnValue(partialDb.db);

    const partialRes = await provisionStudentAction(
      {},
      fd([
        ["email", "partial@example.com"],
        ["displayName", "Partial Student"],
        ["courseIds", COURSE_A],
        ["courseIds", COURSE_B],
      ]),
    );
    expect(partialRes.error).toMatch(/some course enrollments failed/i);
    expect(partialRes.partial).toMatchObject({
      userId: CREATED_ID,
      email: "partial@example.com",
      enrolledCourseIds: [COURSE_A],
      failedCourseIds: [COURSE_B],
    });

    // Rejects invalid email on retry before accessing admin client
    const badRetryEmail = await retryStudentEnrollmentsAction(
      {},
      fd([
        ["userId", STUDENT_ID],
        ["email", "not-an-email"],
        ["courseIds", COURSE_B],
      ]),
    );
    expect(badRetryEmail.error).toBe("Enter a valid email address.");

    // Still fails partially with valid normalized email
    const retryPartialDb = makeAdminClient({ failEnrollmentCourseIds: [COURSE_B] });
    getSupabaseAdminClientMock.mockReturnValue(retryPartialDb.db);
    const retryPartial = await retryStudentEnrollmentsAction(
      {},
      fd([
        ["userId", STUDENT_ID],
        ["email", "  Partial@Example.com  "],
        ["courseIds", COURSE_B],
      ]),
    );
    expect(retryPartial.partial).toEqual({
      userId: STUDENT_ID,
      email: "Partial@Example.com",
      enrolledCourseIds: [],
      failedCourseIds: [COURSE_B],
    });

    // Rejects non-student account and succeeds for student when email omitted
    const nonStudent = await retryStudentEnrollmentsAction(
      {},
      fd([
        ["userId", TEACHER_ID],
        ["courseIds", COURSE_B],
      ]),
    );
    expect(nonStudent.error).toBe("Target account is not a student.");

    const retryOkDb = makeAdminClient();
    getSupabaseAdminClientMock.mockReturnValue(retryOkDb.db);
    const retryOk = await retryStudentEnrollmentsAction(
      {},
      fd([
        ["userId", STUDENT_ID],
        ["courseIds", COURSE_B],
      ]),
    );
    expect(retryOk).toEqual({ success: "Enrolled student in 1 remaining course(s)." });
  });
});

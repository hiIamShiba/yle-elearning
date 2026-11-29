import { beforeEach, describe, expect, it, vi } from "vitest";

const requireRoleMock = vi.hoisted(() => vi.fn());
const getSupabaseAdminClientMock = vi.hoisted(() => vi.fn());
const getSupabaseServerClientMock = vi.hoisted(() => vi.fn());
const revalidatePathMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth/require-role", () => ({ requireRole: requireRoleMock }));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdminClient: getSupabaseAdminClientMock }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: getSupabaseServerClientMock }));
vi.mock("next/cache", () => ({ revalidatePath: revalidatePathMock }));

import { createExerciseReportAction, updateReportStatusAction } from "@/features/reports/actions";

const ADMIN_ID = "11111111-1111-4111-8111-111111111111";
const TEACHER_ID = "22222222-2222-4222-8222-222222222222";
const STUDENT_ID = "33333333-3333-4333-8333-333333333333";
const EXERCISE_ID = "44444444-4444-4444-8444-444444444444";
const COURSE_ID = "55555555-5555-4555-8555-555555555555";
const REPORT_ID = "66666666-6666-4666-8666-666666666666";

function fd(entries: Array<[string, string]>): FormData {
  const form = new FormData();
  for (const [k, v] of entries) form.append(k, v);
  return form;
}

describe("exercise report actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("enforces role checks before touching Supabase clients", async () => {
    requireRoleMock.mockRejectedValue(new Error("DENIED"));

    await expect(createExerciseReportAction({}, new FormData())).rejects.toThrow("DENIED");
    expect(requireRoleMock).toHaveBeenCalledWith("admin");
    expect(getSupabaseAdminClientMock).not.toHaveBeenCalled();

    await expect(updateReportStatusAction({}, new FormData())).rejects.toThrow("DENIED");
    expect(requireRoleMock).toHaveBeenCalledWith("teacher", "admin");
    expect(getSupabaseServerClientMock).not.toHaveBeenCalled();
  });

  it("validates recipient role, sends open report with server sender_id, and handles duplicate requestKey", async () => {
    requireRoleMock.mockResolvedValue({ id: ADMIN_ID, role: "admin" });

    let existingByRequestKey: { id: string } | null = null;
    let insertError: { code?: string; message?: string } | null = null;
    let recipientRole = "teacher";
    const insertedPayloads: unknown[] = [];

    const adminDb = {
      from(table: string) {
        let eqCol = "";
        let eqVal: unknown = null;
        return {
          select() {
            return this;
          },
          eq(col: string, val: unknown) {
            eqCol = col;
            eqVal = val;
            return this;
          },
          insert(payload: unknown) {
            insertedPayloads.push(payload);
            return this;
          },
          maybeSingle: async () => {
            if (table === "exercise_reports" && eqCol === "request_key") {
              return { data: existingByRequestKey, error: null };
            }
            if (table === "exercises") {
              return { data: { id: EXERCISE_ID, course_id: COURSE_ID }, error: null };
            }
            if (table === "profiles" && eqVal === TEACHER_ID) {
              return { data: { id: TEACHER_ID, role: recipientRole }, error: null };
            }
            return { data: null, error: null };
          },
          single: async () => {
            if (insertError) return { data: null, error: insertError };
            return { data: { id: REPORT_ID }, error: null };
          },
        };
      },
    };
    getSupabaseAdminClientMock.mockReturnValue(adminDb);

    // Rejects non-teacher recipient
    recipientRole = "student";
    const badRecipient = await createExerciseReportAction(
      {},
      fd([
        ["exerciseId", EXERCISE_ID],
        ["recipientId", TEACHER_ID],
        ["reason", "Check item 2"],
      ]),
    );
    expect(badRecipient).toEqual({ error: "Recipient must be a teacher account." });

    // Sends open report with sender_id = ADMIN_ID
    recipientRole = "teacher";
    const sent = await createExerciseReportAction(
      {},
      fd([
        ["exerciseId", EXERCISE_ID],
        ["recipientId", TEACHER_ID],
        ["reason", "Typo in prompt"],
        ["requestKey", "report-key-1234"],
      ]),
    );
    expect(sent).toEqual({ success: "Report sent to the teacher's inbox.", reportId: REPORT_ID });
    expect(insertedPayloads[0]).toEqual({
      exercise_id: EXERCISE_ID,
      course_id: COURSE_ID,
      sender_id: ADMIN_ID,
      recipient_id: TEACHER_ID,
      reason: "Typo in prompt",
      status: "open",
      request_key: "report-key-1234",
    });

    // Idempotent pre-check hit
    existingByRequestKey = { id: REPORT_ID };
    const replayed = await createExerciseReportAction(
      {},
      fd([
        ["exerciseId", EXERCISE_ID],
        ["recipientId", TEACHER_ID],
        ["reason", "Typo in prompt"],
        ["requestKey", "report-key-1234"],
      ]),
    );
    expect(replayed).toEqual({
      success: "Report already delivered to the teacher's inbox.",
      reportId: REPORT_ID,
    });

    // Idempotent 23505 race recovery
    existingByRequestKey = null;
    insertError = { code: "23505", message: "duplicate key" };
    let raceLookupCount = 0;
    const adminRaceDb = {
      from(table: string) {
        return {
          select() {
            return this;
          },
          eq() {
            return this;
          },
          insert() {
            return this;
          },
          maybeSingle: async () => {
            if (table === "exercise_reports") {
              raceLookupCount += 1;
              return { data: raceLookupCount === 1 ? null : { id: REPORT_ID }, error: null };
            }
            if (table === "exercises") return { data: { id: EXERCISE_ID, course_id: COURSE_ID }, error: null };
            return { data: { id: TEACHER_ID, role: "teacher" }, error: null };
          },
          single: async () => ({ data: null, error: { code: "23505" } }),
        };
      },
    };
    getSupabaseAdminClientMock.mockReturnValue(adminRaceDb);
    const raceRecovered = await createExerciseReportAction(
      {},
      fd([
        ["exerciseId", EXERCISE_ID],
        ["recipientId", TEACHER_ID],
        ["reason", "Typo in prompt"],
        ["requestKey", "report-key-race"],
      ]),
    );
    expect(raceRecovered).toEqual({
      success: "Report already delivered to the teacher's inbox.",
      reportId: REPORT_ID,
    });
  });

  it("updates only status and resolution_note without sending acknowledged_at or resolved_at", async () => {
    requireRoleMock.mockResolvedValue({ id: STUDENT_ID, role: "teacher" });
    const updatePayloads: Array<Record<string, unknown>> = [];
    let updateResponse: { data: { id: string; status: string } | null; error: { message: string } | null } = {
      data: { id: REPORT_ID, status: "acknowledged" },
      error: null,
    };

    const sessionDb = {
      from() {
        return {
          update(fields: Record<string, unknown>) {
            updatePayloads.push(fields);
            return this;
          },
          eq() {
            return this;
          },
          select() {
            return this;
          },
          maybeSingle: async () => updateResponse,
        };
      },
    };
    getSupabaseServerClientMock.mockResolvedValue(sessionDb);

    const ackRes = await updateReportStatusAction(
      {},
      fd([
        ["reportId", REPORT_ID],
        ["status", "acknowledged"],
      ]),
    );
    expect(ackRes).toEqual({ success: "Report marked as acknowledged.", reportId: REPORT_ID });
    expect(updatePayloads[0]).toEqual({ status: "acknowledged" });
    expect(updatePayloads[0]).not.toHaveProperty("acknowledged_at");
    expect(updatePayloads[0]).not.toHaveProperty("resolved_at");

    updateResponse = { data: { id: REPORT_ID, status: "resolved" }, error: null };
    const resolveRes = await updateReportStatusAction(
      {},
      fd([
        ["reportId", REPORT_ID],
        ["status", "resolved"],
        ["resolutionNote", "Fixed typo"],
      ]),
    );
    expect(resolveRes).toEqual({ success: "Report marked as resolved.", reportId: REPORT_ID });
    expect(updatePayloads[1]).toEqual({ status: "resolved", resolution_note: "Fixed typo" });
    expect(updatePayloads[1]).not.toHaveProperty("acknowledged_at");
    expect(updatePayloads[1]).not.toHaveProperty("resolved_at");

    // Handles RLS denial cleanly
    updateResponse = { data: null, error: { message: "permission denied" } };
    const deniedRes = await updateReportStatusAction(
      {},
      fd([
        ["reportId", REPORT_ID],
        ["status", "acknowledged"],
      ]),
    );
    expect(deniedRes).toEqual({ error: "permission denied" });
  });
});

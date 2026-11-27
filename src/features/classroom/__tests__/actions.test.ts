import { beforeEach, describe, expect, it, vi } from "vitest";

const requireRole = vi.fn();
const rpc = vi.fn();
const client = vi.fn(async () => ({ rpc }));
vi.mock("@/lib/auth/require-role", () => ({ requireRole }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: client }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
const { addMember } = await import("@/features/classroom/actions");
const groupId = "11111111-1111-4111-8111-111111111111";
function form(email: string, id = groupId) { const data = new FormData(); data.set("groupId", id); data.set("email", email); return data; }
beforeEach(() => { vi.clearAllMocks(); requireRole.mockResolvedValue({id: "teacher"}); rpc.mockResolvedValue({data: true, error: null}); });
describe("addMember", () => {
  it("requires a teacher or admin before making a request", async () => {
    requireRole.mockRejectedValue(new Error("forbidden"));
    await expect(addMember({}, form("student@example.com"))).rejects.toThrow("forbidden");
    expect(client).not.toHaveBeenCalled();
  });
  it("rejects malformed group ids and email addresses", async () => {
    expect(await addMember({}, form("bad"))).toHaveProperty("error");
    expect(await addMember({}, form("student@example.com", "bad"))).toHaveProperty("error");
    expect(client).not.toHaveBeenCalled();
  });
  it("uses only the scoped email lookup and reports success", async () => {
    expect(await addMember({}, form(" student@example.com "))).toHaveProperty("success");
    expect(rpc).toHaveBeenCalledWith("add_classroom_member", {p_group_id: groupId, p_student_email: "student@example.com"});
  });
  it("does not disclose lookup or database errors", async () => {
    rpc.mockResolvedValue({data: null, error: new Error("sensitive detail")});
    const result = await addMember({}, form("student@example.com"));
    expect(result.error).toBeTruthy();
    expect(JSON.stringify(result)).not.toContain("sensitive detail");
  });
});

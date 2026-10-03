import { beforeEach, describe, expect, it, vi } from "vitest";

const getUserMock = vi.fn();
const redirectMock = vi.fn(() => {
  throw new Error("NEXT_REDIRECT");
});

// `cookies()` only exists in a request scope, and these tests never touch the network,
// so the client factory is replaced wholesale rather than faked cookie by cookie.
const selectChain = {
  eq: vi.fn(),
  maybeSingle: vi.fn(),
};

vi.mock("@/lib/supabase/server", () => ({
  getSupabaseServerClient: vi.fn(async () => ({
    auth: { getUser: getUserMock },
    from: vi.fn(() => ({ select: () => selectChain })),
  })),
}));

vi.mock("next/navigation", () => ({
  redirect: redirectMock,
}));

const { getProfile } = await import("@/lib/auth/get-profile");
const { requireAuth } = await import("@/lib/auth/require-auth");
const { requireRole } = await import("@/lib/auth/require-role");

const SESSION_USER = { id: "user-1111", email: "student@example.com" };

function profileRow(overrides: Record<string, unknown> = {}) {
  return {
    id: SESSION_USER.id,
    role: "student",
    display_name: "Test Student",
    created_at: "2026-10-02T00:00:00Z",
    updated_at: "2026-10-02T00:00:00Z",
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  getUserMock.mockResolvedValue({ data: { user: SESSION_USER }, error: null });
  selectChain.maybeSingle.mockResolvedValue({ data: profileRow(), error: null });
  selectChain.eq.mockReturnValue(selectChain);
});

describe("getProfile", () => {
  it("returns null when there is no session", async () => {
    getUserMock.mockResolvedValue({ data: { user: null }, error: null });
    expect(await getProfile()).toBeNull();
  });

  it("returns null when the auth server rejects the token", async () => {
    getUserMock.mockResolvedValue({ data: { user: null }, error: { message: "bad jwt" } });
    expect(await getProfile()).toBeNull();
  });

  it("queries by the session user id, never a caller-supplied one", async () => {
    await getProfile();
    expect(selectChain.eq).toHaveBeenCalledWith("id", SESSION_USER.id);
  });

  it("returns null when an auth user has no profile row", async () => {
    selectChain.maybeSingle.mockResolvedValue({ data: null, error: null });
    expect(await getProfile()).toBeNull();
  });

  it("returns null on a query error rather than throwing", async () => {
    selectChain.maybeSingle.mockResolvedValue({ data: null, error: { message: "boom" } });
    expect(await getProfile()).toBeNull();
  });
});

describe("requireAuth", () => {
  it("returns the session user when signed in", async () => {
    expect((await requireAuth()).id).toBe(SESSION_USER.id);
  });

  it("redirects to the login page when signed out", async () => {
    getUserMock.mockResolvedValue({ data: { user: null }, error: null });
    await expect(requireAuth()).rejects.toThrow("NEXT_REDIRECT");
    expect(redirectMock).toHaveBeenCalledWith("/login");
  });

  it("encodes returnTo into the login url", async () => {
    getUserMock.mockResolvedValue({ data: { user: null }, error: null });
    await expect(requireAuth("/teacher/lessons")).rejects.toThrow();
    expect(redirectMock).toHaveBeenCalledWith("/login?next=%2Fteacher%2Flessons");
  });
});

describe("requireRole", () => {
  it("returns the profile when the role is allowed", async () => {
    selectChain.maybeSingle.mockResolvedValue({
      data: profileRow({ role: "teacher" }),
      error: null,
    });
    expect((await requireRole("teacher", "admin")).role).toBe("teacher");
  });

  it("redirects to login when there is no profile", async () => {
    getUserMock.mockResolvedValue({ data: { user: null }, error: null });
    await expect(requireRole("teacher")).rejects.toThrow("NEXT_REDIRECT");
    expect(redirectMock).toHaveBeenCalledWith("/login");
  });

  it("denies a signed-in user whose role is not allowed", async () => {
    await expect(requireRole("teacher", "admin")).rejects.toThrow("NEXT_REDIRECT");
    expect(redirectMock).toHaveBeenCalledWith("/forbidden");
  });

  it("lets a teacher through a student-only gate fail", async () => {
    selectChain.maybeSingle.mockResolvedValue({
      data: profileRow({ role: "teacher" }),
      error: null,
    });
    await expect(requireRole("student")).rejects.toThrow("NEXT_REDIRECT");
    expect(redirectMock).toHaveBeenCalledWith("/forbidden");
  });

  it("fails closed on a role value outside the enum", async () => {
    // The CHECK constraint should make this impossible. If it ever happens, denying
    // is the safe outcome rather than widening access via a cast.
    selectChain.maybeSingle.mockResolvedValue({
      data: profileRow({ role: "superuser" }),
      error: null,
    });
    await expect(requireRole("teacher", "admin", "student")).rejects.toThrow(
      "NEXT_REDIRECT",
    );
    expect(redirectMock).toHaveBeenCalledWith("/forbidden");
  });
});

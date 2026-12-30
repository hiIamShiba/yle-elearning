import { afterEach, expect, it, vi } from "vitest";
import { signIn } from "@/lib/auth/actions";

const password = vi.fn();
const profile = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  getSupabaseServerClient: async () => ({
    auth: { signInWithPassword: password },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: profile }) }) }),
  }),
}));
vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error(path); } }));

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it.each(["password", "profile"])("reports a stalled %s step without exposing account data", async (step) => {
  vi.useFakeTimers();
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const form = new FormData();
  form.set("email", "test@example.com");
  form.set("password", "test-only-password");
  let release!: () => void;
  const blocked = new Promise<void>((resolve) => { release = resolve; });
  password.mockImplementation(async () => {
    if (step === "password") await blocked;
    return { data: { user: { id: "private" } } };
  });
  profile.mockImplementation(async () => {
    if (step === "profile") await blocked;
    return { data: { role: "teacher" } };
  });
  const result = expect(signIn({ error: null, notice: null }, form)).rejects.toThrow("/teacher");
  await vi.advanceTimersByTimeAsync(2999);
  expect(warn).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(warn.mock.calls).toEqual([["slow_sign_in", { step, elapsedMs: 3000 }]]);
  release();
  await result;
  await vi.advanceTimersByTimeAsync(5000);
  expect(warn).toHaveBeenCalledTimes(1);
});

import { expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/require-auth", () => ({ requireAuth: async () => ({ id: "learner" }) }));
vi.mock("@/lib/supabase/admin", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: async () => ({ from }) }));

const attempts = Array.from({ length: 1000 }, () => ({ exercise_id: "first" }));
attempts.push({ exercise_id: "last" });
const from = vi.fn((table: string) => ({
  select: vi.fn().mockReturnThis(),
  eq: vi.fn().mockReturnThis(),
  not: vi.fn().mockReturnThis(),
  order: vi.fn().mockReturnThis(),
  range: (start: number, end: number) => ({
    data: table === "attempts" ? attempts.slice(start, end + 1) : [],
    error: null,
  }),
}));

it("loads only catalog fields and distinct completed exercises across all pages", async () => {
  const { loadCourseOverview } = await import("@/features/learning/loader");
  const data = await loadCourseOverview();
  expect(data.completedIds).toEqual(new Set(["first", "last"]));
  expect(from.mock.calls.map(([table]) => table).sort()).toEqual([
    "attempts", "attempts", "course_skills", "courses", "exercises", "skills",
  ]);
  from.mock.calls.forEach(([table], i) => {
    const query = from.mock.results[i].value;
    if (table === "attempts") {
      expect(query.select).toHaveBeenCalledWith("exercise_id");
      expect(query.eq).toHaveBeenCalledWith("user_id", "learner");
      expect(query.eq).toHaveBeenCalledWith("is_completed", true);
      expect(query.not).toHaveBeenCalledWith("submitted_at", "is", null);
    }
    if (table === "exercises") {
      expect(query.select).toHaveBeenCalledWith("id, course_id, skill_id");
      expect(query.eq).toHaveBeenCalledWith("is_published", true);
    }
  });
});

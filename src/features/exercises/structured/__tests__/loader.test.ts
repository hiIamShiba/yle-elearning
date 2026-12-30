import { expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/require-auth", () => ({ requireAuth: vi.fn() }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("not found"); } }));
vi.mock("@/lib/media/playback", () => ({ loadVisibleMediaPlayback: vi.fn(async () => new Map()) }));
vi.mock("@/lib/supabase/admin", () => ({
  getSupabaseAdminClient: () => ({ from: () => ({ select: keySelect }) }),
}));
vi.mock("@/lib/supabase/server", () => ({
  getSupabaseServerClient: () => ({ from: (table: string) => ({
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: () => ({ data: { id, exercise_type: "listening_test", is_published: true } }),
    data: rows[table],
    order: vi.fn().mockReturnThis(),
  }) }),
}));

const id = "12345678-1234-4234-8234-123456789abc";
const rows: Record<string, object[]> = {
  exercise_parts: [{ id: "part" }],
  exercise_items: [{ id: "item", item_kind: "question" }],
  exercise_media_links: [{ media_asset_id: "audio" }],
};
const keySelect = vi.fn(() => ({ in: async () => ({ data: [] }) }));

it("starts media resolution alongside key validation but rejects a missing answer key", async () => {
  const { loadStructuredExercise } = await import("@/features/exercises/structured/loader");
  const { loadVisibleMediaPlayback } = await import("@/lib/media/playback");
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  keySelect.mockReturnValueOnce({ in: async () => { await pending; return { data: [] }; } });
  const result = expect(loadStructuredExercise(id)).rejects.toThrow("not found");
  try {
    await vi.waitFor(() => expect(keySelect).toHaveBeenCalledWith("exercise_item_id"));
    expect(loadVisibleMediaPlayback).toHaveBeenCalledWith(["audio"]);
  } finally {
    release();
    await result;
  }
});

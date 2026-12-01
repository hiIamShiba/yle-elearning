import { describe, expect, it, vi } from "vitest";

const { session, admin, presign } = vi.hoisted(() => ({
  session: vi.fn(), admin: vi.fn(), presign: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: session }));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdminClient: admin }));
vi.mock("@/lib/media/storage", () => ({ presignDownloadUrl: presign }));

import { loadVisibleMediaPlayback } from "@/lib/media/playback";

describe("batch playback", () => {
  it("uses two asset reads and signs authorized keys with bounded concurrency for a 25-asset paper", async () => {
    const ids = Array.from({ length: 25 }, () => crypto.randomUUID());
    const visible = ids.slice(0, -1);
    const expiresAt = "2026-11-30T01:00:00Z";
    const visibleReads = vi.fn(async () => ({
      error: null, data: visible.map((id) => ({ id, duration_ms: 1000 })),
    }));
    const keyReads = vi.fn(async () => ({
      error: null, data: visible.map((id) => ({ id, object_key: `audio/${id}`, upload_state: "ready" })),
    }));
    session.mockResolvedValue({ from: () => ({ select: () => ({ in: visibleReads }) }) });
    admin.mockReturnValue({ from: () => ({ select: () => ({ in: keyReads }) }) });
    let active = 0;
    let peak = 0;
    presign.mockImplementation(async (key: string) => {
      active += 1;
      peak = Math.max(peak, active);
      await Promise.resolve();
      active -= 1;
      return { url: `https://example.test/${key}`, expiresAt };
    });

    const playback = await loadVisibleMediaPlayback([...ids, ids[0]]);

    expect(visibleReads).toHaveBeenCalledExactlyOnceWith("id", ids);
    expect(keyReads).toHaveBeenCalledExactlyOnceWith("id", visible);
    expect(presign).toHaveBeenCalledTimes(visible.length);
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThanOrEqual(6);
    expect([...playback.keys()]).toEqual(visible);
    expect(playback.get(ids[0])).toEqual({
      url: `https://example.test/audio/${ids[0]}`, expiresAt, durationMs: 1000,
    });
  });
});

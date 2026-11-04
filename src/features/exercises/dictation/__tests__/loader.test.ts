import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
type Tables = Record<string, Row[]>;
const EX = "11111111-1111-4111-8111-111111111111";
const ITEM1 = "22222222-2222-4222-8222-222222222222";
const ITEM2 = "33333333-3333-4333-8333-333333333333";
const SEG1 = "44444444-4444-4444-8444-444444444444";
const SEG2 = "55555555-5555-4555-8555-555555555555";
const ASSET = "66666666-6666-4666-8666-666666666666";
let tables: Tables;
let visible: Row[];
let queries: { client: string; table: string; columns: string }[];
let failedTable: string | null;
const auth = vi.fn();
const playback = vi.fn();
const adminClient = vi.fn(() => client("admin"));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/require-auth", () => ({ requireAuth: auth }));
vi.mock("@/lib/media/actions", () => ({ createPlaybackUrl: playback }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: async () => client("session") }));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdminClient: adminClient }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); } }));

function client(kind: "session" | "admin") {
  return { from(table: string) {
    let rows = kind === "session" ? visible : (tables[table] ?? []);
    let columns = "";
    const builder = {
      select(value: string) { columns = value; queries.push({ client: kind, table, columns }); return this; },
      eq(key: string, value: unknown) { rows = rows.filter(row => row[key] === value); return this; },
      in(key: string, values: unknown[]) { rows = rows.filter(row => values.includes(row[key])); return this; },
      order(key: string) { rows = [...rows].sort((a, b) => Number(a[key]) - Number(b[key])); return this; },
      maybeSingle() { return Promise.resolve({ data: project()[0] ?? null, error: failedTable === table ? new Error("db") : null }); },
      then(resolve: (value: { data: Row[] | null; error: Error | null }) => unknown) {
        return Promise.resolve({ data: failedTable === table ? null : project(), error: failedTable === table ? new Error("db") : null }).then(resolve);
      },
    };
    function project() { return rows.map(row => Object.fromEntries(columns.split(",").map(c => [c.trim(), row[c.trim()]]))); }
    return builder;
  } };
}

const { loadDictationExercise } = await import("@/features/exercises/dictation/loader");

beforeEach(() => {
  vi.clearAllMocks(); queries = []; failedTable = null;
  auth.mockResolvedValue({ id: "user" });
  playback.mockResolvedValue({ ok: true, url: "https://audio", expiresAt: "expiry", durationMs: 3000 });
  visible = [{ id: EX, slug: "dictation", title: "Title", instructions: null, exercise_type: "dictation", is_published: true, settings: { answer: "secret" } }];
  tables = {
    exercise_items: [
      { id: ITEM2, exercise_id: EX, position: 2, prompt: null, media_segment_id: SEG2, content: { transcript: "secret" } },
      { id: ITEM1, exercise_id: EX, position: 1, prompt: "Listen", media_segment_id: SEG1, content: { transcript: "secret" } },
    ],
    media_segments: [{ id: SEG1, media_asset_id: ASSET, start_ms: 0, end_ms: 1000 }, { id: SEG2, media_asset_id: ASSET, start_ms: 1000, end_ms: 2000 }],
    media_assets: [{ id: ASSET, upload_state: "ready", duration_ms: 3000, object_key: "secret" }],
    answer_keys: [{ exercise_item_id: ITEM1, answer: "secret" }, { exercise_item_id: ITEM2, answer: "secret" }],
  };
});

describe("loadDictationExercise", () => {
  it("returns only the approved payload and signs once for a shared asset", async () => {
    expect(await loadDictationExercise(EX)).toEqual({ exerciseId: EX, title: "Title", instructions: null, items: [
      { id: ITEM1, position: 1, prompt: "Listen", mediaAssetId: ASSET, startMs: 0, endMs: 1000, audioUrl: "https://audio", expiresAt: "expiry" },
      { id: ITEM2, position: 2, prompt: null, mediaAssetId: ASSET, startMs: 1000, endMs: 2000, audioUrl: "https://audio", expiresAt: "expiry" },
    ] });
    expect(playback).toHaveBeenCalledExactlyOnceWith(ASSET);
    expect(queries).toEqual([
      { client: "session", table: "exercises", columns: "id, slug, title, instructions, exercise_type, is_published" },
      { client: "admin", table: "exercise_items", columns: "id, position, prompt, media_segment_id" },
      { client: "admin", table: "media_segments", columns: "id, media_asset_id, start_ms, end_ms" },
      { client: "admin", table: "media_assets", columns: "id, upload_state, duration_ms" },
      { client: "admin", table: "answer_keys", columns: "exercise_item_id" },
    ]);
  });
  it("authenticates before any read", async () => {
    auth.mockRejectedValue(new Error("REDIRECT"));
    await expect(loadDictationExercise(EX)).rejects.toThrow("REDIRECT");
    expect(queries).toEqual([]); expect(adminClient).not.toHaveBeenCalled(); expect(playback).not.toHaveBeenCalled();
  });
  it("signs each distinct asset once and assigns its own URL", async () => {
    const secondAsset = "77777777-7777-4777-8777-777777777777";
    tables.media_segments[1].media_asset_id = secondAsset;
    tables.media_assets.push({ id: secondAsset, upload_state: "ready", duration_ms: null });
    playback.mockImplementation(async (id: string) => ({ ok: true, url: `https://audio/${id}`, expiresAt: "expiry", durationMs: null }));
    const payload = await loadDictationExercise(EX);
    expect(payload.items.map(item => item.audioUrl)).toEqual([`https://audio/${ASSET}`, `https://audio/${secondAsset}`]);
    expect(playback).toHaveBeenCalledTimes(2);
    expect(playback).toHaveBeenCalledWith(ASSET);
    expect(playback).toHaveBeenCalledWith(secondAsset);
  });
  it("rejects malformed ids without querying", async () => {
    await expect(loadDictationExercise("bad")).rejects.toThrow("NOT_FOUND");
    expect(queries).toEqual([]); expect(adminClient).not.toHaveBeenCalled(); expect(playback).not.toHaveBeenCalled();
  });
  it.each(["invisible", "wrong type", "unpublished", "query error"])("denies %s before service reads or signing", async reason => {
    if (reason === "invisible") visible = [];
    if (reason === "wrong type") visible[0].exercise_type = "other";
    if (reason === "unpublished") visible[0].is_published = false;
    if (reason === "query error") failedTable = "exercises";
    await expect(loadDictationExercise(EX)).rejects.toThrow("NOT_FOUND");
    expect(adminClient).not.toHaveBeenCalled(); expect(playback).not.toHaveBeenCalled();
  });
  it.each(["zero items", "missing segment link", "missing segment", "missing key", "missing asset", "pending asset", "negative bounds", "reversed bounds", "beyond duration"])("fails closed for %s", async reason => {
    if (reason === "zero items") tables.exercise_items = [];
    if (reason === "missing segment link") tables.exercise_items[0].media_segment_id = null;
    if (reason === "missing segment") tables.media_segments.pop();
    if (reason === "missing key") tables.answer_keys.pop();
    if (reason === "missing asset") tables.media_assets = [];
    if (reason === "pending asset") tables.media_assets[0].upload_state = "pending";
    if (reason === "negative bounds") tables.media_segments[0].start_ms = -1;
    if (reason === "reversed bounds") tables.media_segments[0].end_ms = 0;
    if (reason === "beyond duration") tables.media_segments[0].end_ms = 4000;
    await expect(loadDictationExercise(EX)).rejects.toThrow("NOT_FOUND");
    expect(playback).not.toHaveBeenCalled();
  });
  it.each(["exercise_items", "media_segments", "media_assets", "answer_keys"])("fails closed on %s query error", async table => {
    failedTable = table;
    await expect(loadDictationExercise(EX)).rejects.toThrow("NOT_FOUND"); expect(playback).not.toHaveBeenCalled();
  });
  it("fails closed if playback cannot be signed", async () => {
    playback.mockResolvedValue({ ok: false, error: "unavailable" });
    await expect(loadDictationExercise(EX)).rejects.toThrow("NOT_FOUND");
  });
  it("fails closed if signing throws", async () => {
    playback.mockRejectedValue(new Error("unavailable"));
    await expect(loadDictationExercise(EX)).rejects.toThrow("NOT_FOUND");
  });
});

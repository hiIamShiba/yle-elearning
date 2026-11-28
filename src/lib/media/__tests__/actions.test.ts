import { beforeEach, describe, expect, it, vi } from "vitest";

import { MEDIA_NOT_AVAILABLE, MEDIA_TEMPORARILY_UNAVAILABLE } from "@/lib/media/errors";
import { MAX_UPLOAD_BYTES } from "@/lib/media/limits";

/**
 * Authorization and error copy for the four Server Actions.
 *
 * Only the outer edges are replaced: the two Supabase client modules, the R2 module, and
 * `next/navigation`'s `redirect`. Everything between them -- `requireRole`, `requireAuth`,
 * `getProfile`, and all of `register.ts` -- runs for real against in-memory tables, so the ordering
 * guarantee (nothing is written before validation finishes), the `upload_state` gate on attach and
 * the segment-bounds rules are exercised rather than asserted against a mock's return value. A
 * suite that mocked `register.ts` would pass with every negative case returning `{ ok: false }` for
 * the wrong reason.
 *
 * The two table sets are the point of the fake. `service_role` bypasses RLS, so the service-role
 * client sees every row while the cookie-scoped client sees only what a policy would admit. That
 * is what makes a draft asset findable by `readObjectKeyAsService` and invisible to
 * `findVisibleAsset`, which is precisely the situation `createPlaybackUrl` has to survive.
 */

type Row = Record<string, unknown>;
type Tables = Record<string, Row[]>;

const TEACHER_ID = "11111111-1111-4111-8111-111111111111";
const STUDENT_ID = "22222222-2222-4222-8222-222222222222";
const COURSE_ID = "33333333-3333-4333-8333-333333333333";
const SKILL_ID = "44444444-4444-4444-8444-444444444444";
const EXERCISE_ID = "55555555-5555-4555-8555-555555555555";
const CLOZE_EXERCISE_ID = "88888888-8888-4888-8888-888888888888";
const ITEM_ID = "66666666-6666-4666-8666-666666666666";
const ASSET_ID = "77777777-7777-4777-8777-777777777777";

const COURSE_SLUG = "b1-preliminary";
const SKILL_CODE = "LISTENING";
const EXERCISE_SLUG = "listening-dictation-001";
const OBJECT_KEY = `courses/${COURSE_SLUG}/${SKILL_CODE}/${EXERCISE_SLUG}/audio/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee.mp3`;
const EXPIRES_AT = "2026-10-05T00:05:00.000Z";

const headObjectMock = vi.fn();
const presignUploadUrlMock = vi.fn();
const presignDownloadUrlMock = vi.fn();

vi.mock("@/lib/media/storage", () => ({
  headObject: headObjectMock,
  presignUploadUrl: presignUploadUrlMock,
  presignDownloadUrl: presignDownloadUrlMock,
}));

/** Rewritten per test; the factories below read them when they are first called, not when hoisted. */
let adminTables: Tables = {};
let sessionTables: Tables = {};
let sessionUser: { id: string } | null = null;

/**
 * Every column list each client asked for, in order.
 *
 * This is how the playback ordering becomes observable. `readObjectKeyAsService` bypasses the
 * policy that `findVisibleAsset` just enforced, so "the service role read a draft's key" is not a
 * wrong answer from the second call -- it is a wrong answer to the wrong question, and no result
 * value reveals it. Recording which columns were requested *does*: a denied asset must leave no
 * `object_key` read in the log at all.
 */
let queryLog: { client: string; table: string; columns: string }[] = [];

vi.mock("@/lib/supabase/admin", () => ({
  getSupabaseAdminClient: async () => fakeClient(() => adminTables, "admin"),
}));

vi.mock("@/lib/supabase/server", () => ({
  getSupabaseServerClient: async () => fakeClient(() => sessionTables, "session"),
}));

const redirectMock = vi.fn((target: string) => {
  // Mirrors Next.js, where `redirect` signals by throwing. Swallowing it would leave every denied
  // action looking like a resolved one.
  throw new Error(`NEXT_REDIRECT:${target}`);
});

vi.mock("next/navigation", () => ({ redirect: redirectMock }));

const { attachMediaToItem, createPlaybackUrl, finalizeUpload, requestUploadUrl } = await import(
  "@/lib/media/actions"
);

// ---------------------------------------------------------------------------
// In-memory stand-in for PostgREST
// ---------------------------------------------------------------------------

/**
 * The subset of the query builder the media modules use.
 *
 * Only the chain `register.ts` actually builds is implemented -- `select`/`insert`/`update`,
 * `eq`, `single`, `maybeSingle` -- because a general fake would be a second implementation of
 * PostgREST to keep correct, and every method it did not implement would silently return
 * `undefined` and read as an empty result. Columns are projected as PostgREST projects them, so a
 * query asking for a column the grant forbids is *not* simulated: that refusal is the database's
 * and `media-rls.integration.test.ts` covers it against a real project.
 */
function fakeQuery(read: () => Tables, table: string, client: string) {
  const state = {
    action: "select" as "select" | "insert" | "update",
    columns: "*" as string,
    values: {} as Row,
    filters: [] as { column: string; value: unknown }[],
  };

  const rows = () => read()[table] ?? [];
  const matches = (row: Row) => state.filters.every((f) => row[f.column] === f.value);
  const project = (row: Row): Row =>
    state.columns === "*"
      ? { ...row }
      : Object.fromEntries(
          state.columns.split(",").map((name) => {
            const column = name.trim();
            return [column, row[column]];
          }),
        );

  function execute(): Row[] {
    if (state.action === "insert") {
      const inserted = { id: crypto.randomUUID(), ...state.values };
      read()[table] = [inserted, ...rows()];
      return [project(inserted)];
    }

    if (state.action === "update") {
      const before = rows();
      const after = before.map((row) => (matches(row) ? { ...row, ...state.values } : row));
      read()[table] = after;
      return after.filter((row, index) => row !== before[index]).map(project);
    }

    return rows().filter(matches).map(project);
  }

  const chain = {
    select(columns: string) {
      state.columns = columns;
      queryLog.push({ client, table, columns });
      return chain;
    },
    insert(values: Row) {
      state.action = "insert";
      state.values = values;
      return chain;
    },
    update(values: Row) {
      state.action = "update";
      state.values = values;
      return chain;
    },
    eq(column: string, value: unknown) {
      state.filters.push({ column, value });
      return chain;
    },
    single() {
      const data = execute();
      return data.length === 1
        ? { data: data[0], error: null }
        : {
            data: null,
            error: { message: `expected one row, got ${data.length}`, code: "PGRST116" },
          };
    },
    maybeSingle() {
      // PostgREST's own answer when the filters leave more than one row, reproduced rather
      // than answered with `execute()[0]`. The narrower version is what made this task's bug
      // unfalsifiable: `exercises` used to be unique on `(skill_id, slug)`, so exactly one row
      // could match and dropping the type predicate cost nothing. Now that the key is
      // `(skill_id, slug, exercise_type)`, two exercises under one skill may share a slug, and
      // a fake that quietly returned the first would answer `{ ok: true }` for a request whose
      // real counterpart is a coercion error -- the failure this suite has to catch.
      const data = execute();
      if (data.length > 1) {
        return {
          data: null,
          error: { message: `expected at most one row, got ${data.length}`, code: "" },
        };
      }

      return { data: data[0] ?? null, error: null };
    },
  };

  return chain;
}

function fakeClient(read: () => Tables, client: string) {
  return {
    auth: {
      getUser: async () => ({ data: { user: sessionUser }, error: null }),
    },
    from: (table: string) => fakeQuery(read, table, client),
  };
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function profile(role: string, id: string): Row {
  return {
    id,
    role,
    display_name: role,
    created_at: "2026-10-04T00:00:00.000Z",
    updated_at: "2026-10-04T00:00:00.000Z",
  };
}

function baseAdminTables(): Tables {
  return {
    courses: [{ id: COURSE_ID, slug: COURSE_SLUG }],
    skills: [{ id: SKILL_ID, code: SKILL_CODE }],
    course_skills: [{ course_id: COURSE_ID, skill_id: SKILL_ID }],
    teacher_courses: [{ teacher_id: TEACHER_ID, course_id: COURSE_ID }],
    exercises: [
      {
        id: EXERCISE_ID,
        course_id: COURSE_ID,
        skill_id: SKILL_ID,
        slug: EXERCISE_SLUG,
        exercise_type: "dictation",
        is_published: false,
        created_by: TEACHER_ID,
      },
    ],
    exercise_items: [{ id: ITEM_ID, exercise_id: EXERCISE_ID, media_segment_id: null }],
    media_assets: [],
    media_segments: [],
  };
}

/**
 * Writes an asset into the service-role world, and optionally into the session world.
 *
 * `visibleToSession` stands in for the whole §8.1 policy: the row is in `media_assets`, so the
 * service role can find it, and a policy either admits it to the cookie-scoped client or does not.
 * The two tables hold separate objects, exactly as two databases would.
 */
function addAsset(overrides: Partial<Row> = {}, options: { visibleToSession?: boolean } = {}): Row {
  const row: Row = {
    id: ASSET_ID,
    provider: "r2",
    object_key: OBJECT_KEY,
    mime_type: "audio/mpeg",
    upload_state: "ready",
    duration_ms: 1000,
    size_bytes: 2048,
    created_by: TEACHER_ID,
    created_at: "2026-10-04T00:00:00.000Z",
    ...overrides,
  };

  adminTables.media_assets!.push(row);
  if (options.visibleToSession) sessionTables.media_assets = [{ ...row }];

  return row;
}

/** The asset row as it stands after the action under test, read the way a database would answer. */
function assetRow(id: string = ASSET_ID): Row | undefined {
  return adminTables.media_assets!.find((row) => row.id === id);
}

function signInAsStudent(): void {
  sessionUser = { id: STUDENT_ID };
  sessionTables.profiles = [profile("student", STUDENT_ID)];
}

function signOut(): void {
  sessionUser = null;
}

const VALID_UPLOAD = {
  courseSlug: COURSE_SLUG,
  skillCode: SKILL_CODE,
  exerciseSlug: EXERCISE_SLUG,
  exerciseType: "dictation",
  mimeType: "audio/mpeg",
  sizeBytes: 2048,
};

beforeEach(() => {
  vi.clearAllMocks();

  adminTables = baseAdminTables();
  sessionTables = { profiles: [profile("teacher", TEACHER_ID)] };
  sessionUser = { id: TEACHER_ID };
  queryLog = [];

  headObjectMock.mockResolvedValue({ sizeBytes: 2048, contentType: "audio/mpeg" });
  presignUploadUrlMock.mockResolvedValue({ url: "https://r2.example/put?sig=secret", expiresAt: EXPIRES_AT });
  presignDownloadUrlMock.mockResolvedValue({ url: "https://r2.example/get?sig=secret", expiresAt: EXPIRES_AT });
});

// ---------------------------------------------------------------------------

describe("media content ownership", () => {
  it("refuses uploading under another course the teacher is not assigned to before signing or inserting", async () => {
    adminTables.teacher_courses = [];
    expect(await requestUploadUrl(VALID_UPLOAD)).toMatchObject({ ok: false });
    expect(presignUploadUrlMock).not.toHaveBeenCalled();
    expect(adminTables.media_assets).toEqual([]);
  });
  it("refuses finalizing another teacher's asset before reading storage", async () => {
    addAsset({ created_by: STUDENT_ID, upload_state: "pending" });
    expect(await finalizeUpload(ASSET_ID)).toMatchObject({ ok: false });
    expect(headObjectMock).not.toHaveBeenCalled();
    expect(assetRow()?.upload_state).toBe("pending");
  });
  it.each(["foreign exercise", "foreign asset", "published exercise"])("refuses attachment to %s without writing a segment", async (reason) => {
    addAsset({
      created_by: reason === "foreign asset" ? STUDENT_ID : TEACHER_ID,
      ...(reason === "foreign asset" ? { object_key: "courses/other-course/LISTENING/other/audio/x.mp3" } : {}),
    });
    if (reason === "foreign exercise") adminTables.teacher_courses = [];
    if (reason === "published exercise") adminTables.exercises[0].is_published = true;
    expect(await attachMediaToItem({mediaAssetId: ASSET_ID, exerciseItemId: ITEM_ID})).toMatchObject({ok: false});
    expect(adminTables.media_segments).toEqual([]);
    expect(adminTables.exercise_items[0].media_segment_id).toBeNull();
  });
  it("lets an administrator attach another teacher's recording to a draft", async () => {
    sessionTables.profiles = [profile("admin", TEACHER_ID)];
    adminTables.exercises[0].created_by = STUDENT_ID;
    addAsset({created_by: STUDENT_ID});
    expect(await attachMediaToItem({mediaAssetId: ASSET_ID, exerciseItemId: ITEM_ID})).toMatchObject({ok: true});
  });
});

describe("requestUploadUrl", () => {
  it("a student cannot request an upload url", async () => {
    signInAsStudent();

    // `requireRole` redirects, so there is no result object at all -- and therefore no URL in it.
    // Asserted on the mint rather than on the shape: a rejection that still called the presigner
    // would hand a student's browser a signed PUT no test here would catch.
    await expect(requestUploadUrl(VALID_UPLOAD)).rejects.toThrow("NEXT_REDIRECT:/forbidden");
    expect(presignUploadUrlMock).not.toHaveBeenCalled();
    expect(adminTables.media_assets).toEqual([]);
  });

  it("a signed-out caller cannot request an upload url", async () => {
    signOut();

    await expect(requestUploadUrl(VALID_UPLOAD)).rejects.toThrow("NEXT_REDIRECT:/login");
    expect(presignUploadUrlMock).not.toHaveBeenCalled();
    expect(adminTables.media_assets).toEqual([]);
  });

  it("an unknown course is rejected before any row is created", async () => {
    adminTables.courses = [];

    expect(await requestUploadUrl(VALID_UPLOAD)).toEqual({ ok: false, error: expect.any(String) });
    expect(adminTables.media_assets).toEqual([]);
  });

  it("an unlinked course/skill pair is rejected", async () => {
    // `course_skills` is the join that makes a skill part of a course. Without it there is no way
    // to tell whether the slugs name the same course the audio would be filed under.
    adminTables.course_skills = [];

    expect((await requestUploadUrl(VALID_UPLOAD)).ok).toBe(false);
    expect(adminTables.media_assets).toEqual([]);
  });

  it("an unknown exercise is rejected", async () => {
    adminTables.exercises = [];

    expect((await requestUploadUrl(VALID_UPLOAD)).ok).toBe(false);
    expect(adminTables.media_assets).toEqual([]);
  });

  it("resolves an exercise named by its type as well as its slug", async () => {
    // The unique key on `exercises` is (skill_id, slug, exercise_type) since Phase 03 Task 1's
    // migration, so the type is half of the exercise's identity rather than metadata about it.
    // The fixture exercise is a dictation, so a dictation request has to resolve.
    expect(await requestUploadUrl({ ...VALID_UPLOAD, exerciseType: "dictation" })).toMatchObject({
      ok: true,
    });
  });

  it("rejects an exercise type that does not match the exercise", async () => {
    // The reason the type is carried into the lookup instead of being discarded at the
    // boundary: a cloze request against a dictation-only skill must not silently file audio
    // against the dictation, which is what a lookup pinned on the slug alone did.
    const result = await requestUploadUrl({ ...VALID_UPLOAD, exerciseType: "cloze" });

    expect(result).toEqual({
      ok: false,
      error: "The exercise slug does not match any exercise in that skill.",
    });
    expect(adminTables.media_assets).toEqual([]);
  });

  it("requires an exercise type, and names the field to choose", async () => {
    // Without one the exercise cannot be identified at all, so the schema refuses rather than
    // resolving an arbitrary row. Worded like the other three "Choose a …" messages beside it.
    const result = await requestUploadUrl({ ...VALID_UPLOAD, exerciseType: "" });

    expect(result).toEqual({ ok: false, error: "Choose an exercise type for this recording." });
    expect(adminTables.media_assets).toEqual([]);
  });

  it("selects the exercise of the requested type when two exercises share a slug", async () => {
    // The regression the widened key makes reachable, and the one this task exists for. Two
    // exercises under one skill may legitimately share a slug -- dropping
    // `exercises_skill_slug_key` was the entire point -- and `maybeSingle()` refuses two rows
    // rather than picking one. Before the predicate was added, the request below came back
    // `MEDIA_TEMPORARILY_UNAVAILABLE`, because that is how `oneOrThrow` reports a coercion
    // error: an outage message issued for content that was there all along.
    adminTables.exercises = [
      {
        id: EXERCISE_ID,
        course_id: COURSE_ID,
        created_by: TEACHER_ID,
        skill_id: SKILL_ID,
        slug: EXERCISE_SLUG,
        exercise_type: "dictation",
        is_published: false,
      },
      {
        id: CLOZE_EXERCISE_ID,
        course_id: COURSE_ID,
        skill_id: SKILL_ID,
        slug: EXERCISE_SLUG,
        exercise_type: "cloze",
        is_published: false,
        created_by: TEACHER_ID,
      },
    ];

    expect(await requestUploadUrl({ ...VALID_UPLOAD, exerciseType: "dictation" })).toMatchObject({
      ok: true,
    });
    expect(await requestUploadUrl({ ...VALID_UPLOAD, exerciseType: "cloze" })).toMatchObject({
      ok: true,
    });

    // A third type names neither exercise, and is answered with the same message a wrong slug
    // is: the slug and the type together are the exercise's name, so either half being wrong
    // is one wrong name.
    expect(await requestUploadUrl({ ...VALID_UPLOAD, exerciseType: "writing" })).toEqual({
      ok: false,
      error: "The exercise slug does not match any exercise in that skill.",
    });

    // Two accepted requests, two rows, and nothing signed for the refusal.
    expect(adminTables.media_assets).toHaveLength(2);
    expect(presignUploadUrlMock).toHaveBeenCalledTimes(2);
  });

  it("a disallowed mime type names the type in the message", async () => {
    // The teacher's browser reported this type; naming it is the first step in fixing the upload.
    const result = await requestUploadUrl({ ...VALID_UPLOAD, mimeType: "audio/ogg" });

    expect(result.ok).toBe(false);
    expect(result.ok === false && result.error).toContain("audio/ogg");
    expect(adminTables.media_assets).toEqual([]);
  });

  it("an oversize declaration states the cap", async () => {
    const result = await requestUploadUrl({
      ...VALID_UPLOAD,
      sizeBytes: MAX_UPLOAD_BYTES + 1,
    });

    expect(result.ok).toBe(false);
    expect(result.ok === false && result.error).toContain("10");
    expect(result.ok === false && result.error).toContain("MB");
    expect(adminTables.media_assets).toEqual([]);
  });

  it("writes exactly one pending row for a valid request, and none for any rejection", async () => {
    // The positive half is what keeps the negative half honest. Without it "media_assets is empty"
    // would also be true of a `requestUploadUrl` that never writes anything, and the ordering
    // guarantee this suite exists for would pass on a broken implementation.
    const accepted = await requestUploadUrl(VALID_UPLOAD);

    expect(accepted).toMatchObject({
      ok: true,
      mediaAssetId: expect.any(String),
      uploadUrl: "https://r2.example/put?sig=secret",
      expiresAt: EXPIRES_AT,
    });
    expect(accepted.ok && accepted.objectKey).toMatch(
      new RegExp(`^courses/${COURSE_SLUG}/${SKILL_CODE}/${EXERCISE_SLUG}/audio/[\\w-]+\\.mp3$`),
    );

    // The row exists before the bytes do; that is what makes `pending` mean "key minted, object may
    // not exist yet". `created_by` comes from the session, never from the request.
    expect(adminTables.media_assets).toHaveLength(1);

    const created = adminTables.media_assets![0];
    expect(created).toMatchObject({
      id: accepted.ok ? accepted.mediaAssetId : null,
      object_key: accepted.ok ? accepted.objectKey : null,
      mime_type: "audio/mpeg",
      provider: "r2",
      upload_state: "pending",
      created_by: TEACHER_ID,
    });

    // Nothing about the object is known until R2 reports it. The fake does not apply column
    // defaults, so an unwritten column arrives absent rather than null -- which is the same fact.
    expect(created.size_bytes ?? null).toBeNull();
    expect(created.duration_ms ?? null).toBeNull();

    const rejections: unknown[] = [
      { ...VALID_UPLOAD, mimeType: "audio/ogg" },
      { ...VALID_UPLOAD, sizeBytes: MAX_UPLOAD_BYTES + 1 },
      { ...VALID_UPLOAD, sizeBytes: -1 },
      { ...VALID_UPLOAD, courseSlug: "no-such-course" },
      { ...VALID_UPLOAD, skillCode: "no-such-skill" },
      { ...VALID_UPLOAD, exerciseSlug: "no-such-exercise" },
      { ...VALID_UPLOAD, mimeType: 42 },
      { sizeBytes: 2048 },
      "not an object",
    ];

    for (const input of rejections) {
      const rowCount = adminTables.media_assets!.length;
      const result = await requestUploadUrl(input);

      expect(result.ok, `expected ${JSON.stringify(input)} to be rejected`).toBe(false);
      // Spec §4.1: steps 2-4 all complete before the insert, so a rejected request cannot leave a
      // pending row behind. Counted rather than compared to `[]` so a row from an earlier case in
      // the same loop cannot make this pass.
      expect(adminTables.media_assets).toHaveLength(rowCount);
    }

    // And no rejection signed a URL either, for the same reason.
    expect(presignUploadUrlMock).toHaveBeenCalledTimes(1);
  });

  it("reports an unreachable store as retryable rather than as a rejection", async () => {
    presignUploadUrlMock.mockRejectedValue(new Error("getaddrinfo ENOTFOUND r2.example"));

    const result = await requestUploadUrl(VALID_UPLOAD);

    // Spec §9: R2 being down is a 503, not a 500 -- the teacher is told to try again, and is not
    // handed an SDK message that reads as though their file were the problem.
    expect(result.ok).toBe(false);
    expect(result.ok === false && result.error).toBe(MEDIA_TEMPORARILY_UNAVAILABLE);
    expect(JSON.stringify(result)).not.toContain("ENOTFOUND");
  });
});

describe("finalizeUpload", () => {
  it("keeps the first finalization metadata when a ready asset is finalized again", async () => {
    addAsset({upload_state:"ready",duration_ms:1000,size_bytes:2048});
    expect(await finalizeUpload(ASSET_ID, 1)).toEqual({ok:true});
    expect(assetRow()).toMatchObject({duration_ms:1000,size_bytes:2048});
    expect(headObjectMock).not.toHaveBeenCalled();
  });
  it("does not overwrite metadata when another finalizer finishes during the storage check", async () => {
    const asset=addAsset({upload_state:"pending",duration_ms:null});
    headObjectMock.mockImplementationOnce(async () => {
      asset.upload_state="ready"; asset.duration_ms=1000;
      return {sizeBytes:2048,contentType:"audio/mpeg"};
    });
    expect(await finalizeUpload(ASSET_ID, 1)).toMatchObject({ok:false});
    expect(assetRow()).toMatchObject({upload_state:"ready",duration_ms:1000});
  });
  it("finalize refuses an object larger than the cap", async () => {
    // Review Focus 1: the declared `sizeBytes` is client input and only HEAD reveals the truth.
    addAsset({ upload_state: "pending", size_bytes: null });
    headObjectMock.mockResolvedValue({
      sizeBytes: MAX_UPLOAD_BYTES + 1,
      contentType: "audio/mpeg",
    });

    const result = await finalizeUpload(ASSET_ID, 1000);

    expect(result.ok).toBe(false);
    // The row is still pending and still has no size: a refusal must not half-finish the write,
    // because a `ready` row pointing at a truncated object plays as silence.
    expect(assetRow()).toMatchObject({ upload_state: "pending", size_bytes: null });
  });

  it("finalize refuses a pending asset that has no object", async () => {
    addAsset({ upload_state: "pending", size_bytes: null });
    headObjectMock.mockResolvedValue(null);

    const result = await finalizeUpload(ASSET_ID, 1000);

    expect(result.ok).toBe(false);
    expect(result.ok === false && result.error).toMatch(/did not complete/i);
    expect(assetRow()).toMatchObject({ upload_state: "pending", size_bytes: null });
  });

  it("finalize refuses a content-type mismatch", async () => {
    addAsset({ mime_type: "audio/mpeg", upload_state: "pending", size_bytes: null });
    headObjectMock.mockResolvedValue({ sizeBytes: 2048, contentType: "audio/wav" });

    const result = await finalizeUpload(ASSET_ID, 1000);

    // The bytes are not what was validated, so the row stays pending: whatever is in the bucket is
    // not audio this application agreed to store.
    expect(result.ok).toBe(false);
    expect(result.ok === false && result.error).toContain("audio/wav");
    expect(assetRow()).toMatchObject({ upload_state: "pending", size_bytes: null });
  });

  it("records a HEAD length of zero without calling the object empty", async () => {
    // `ObjectHead.sizeBytes` is non-nullable, so an absent Content-Length arrives as 0 -- which
    // means "R2 did not say", not "the file is empty". Rejecting it here would reject a real upload
    // on a truncated response, and treating it as proof of emptiness would delete or distrust a row
    // whose audio is in fact present. Spec §6: a zero-byte object is not rejected.
    addAsset({ upload_state: "pending" });
    headObjectMock.mockResolvedValue({ sizeBytes: 0, contentType: "audio/mpeg" });

    expect(await finalizeUpload(ASSET_ID, 1500)).toEqual({ ok: true });
    expect(assetRow()).toMatchObject({ upload_state: "ready", size_bytes: 0, duration_ms: 1500 });
  });

  it("never puts a presigned url in an error message", async () => {
    addAsset({ upload_state: "pending" });
    headObjectMock.mockResolvedValue({ sizeBytes: 2048, contentType: "audio/wav" });

    const result = await finalizeUpload(ASSET_ID);

    // Spec §9: a presigned URL is a bearer token, so the only thing an error may name is the asset.
    expect(JSON.stringify(result)).not.toContain("r2.example");
    expect(JSON.stringify(result)).toContain(ASSET_ID);
  });

  it("drops a duration it cannot use instead of failing the upload", async () => {
    // `durationMs` is an untrusted hint, so a value that is not a whole, non-negative number of
    // milliseconds is left out of the update entirely. `register.ts` spreads `duration_ms` only
    // when the caller supplies one, which the pre-existing value proves: had the action written
    // `null` instead of omitting the key, 4321 would be gone.
    for (const durationMs of [Number.NaN, -1, 1.5]) {
      adminTables.media_assets = [];
      queryLog = [];
      addAsset({ upload_state: "pending", duration_ms: 4321 });

      expect(await finalizeUpload(ASSET_ID, durationMs)).toEqual({ ok: true });
      expect(assetRow()).toMatchObject({ upload_state: "ready", size_bytes: 2048, duration_ms: 4321 });

      // The service-role *read* is pinned to the two columns finalize actually uses; the second
      // entry is `finalizeAsset`'s RETURNING clause, which the fake records the same way. Widening
      // the read again is how a role that bypasses RLS ends up fetching a row nobody looked at, and
      // no other assertion here would notice.
      expect(
        queryLog
          .filter((query) => query.client === "admin" && query.table === "media_assets")
          .map((query) => query.columns),
      ).toEqual(["object_key, mime_type, created_by, upload_state", "id"]);
    }
  });

  it("finalize rejects a malformed asset id before querying for it", async () => {
    addAsset({ upload_state: "pending", size_bytes: null });

    const result = await finalizeUpload("not-a-uuid");

    // The point of validating here rather than letting PostgREST answer: an unvalidated id comes
    // back as a Postgres 22P02, which this action reports as an unreachable store, so a typo would
    // be shown to a teacher as "please try again" against a store that is working fine.
    expect(result.ok).toBe(false);
    expect(result.ok === false && result.error).toMatch(/not a media asset id/i);
    expect(queryLog.filter((query) => query.table === "media_assets")).toEqual([]);
    expect(headObjectMock).not.toHaveBeenCalled();
    expect(assetRow()).toMatchObject({ upload_state: "pending", size_bytes: null });
  });
});

describe("attachMediaToItem", () => {
  it("attaches a ready asset and links it to the item", async () => {
    addAsset({ upload_state: "ready", duration_ms: 4000 });

    const result = await attachMediaToItem({ mediaAssetId: ASSET_ID, exerciseItemId: ITEM_ID });

    // The happy path is asserted because every negative case below returns `{ ok: false }`: a
    // version of this action that refused everything would pass all of them.
    expect(result).toMatchObject({ ok: true, segmentId: expect.any(String) });
    expect(adminTables.media_segments).toHaveLength(1);
    expect(adminTables.media_segments![0]).toMatchObject({
      media_asset_id: ASSET_ID,
      start_ms: 0,
      end_ms: 4000,
    });
    expect(adminTables.exercise_items![0]).toMatchObject({ media_segment_id: result.ok ? result.segmentId : null });
  });

  it("attach refuses a pending asset", async () => {
    // Review Focus 4: a segment pointing at a missing object produces an item that cannot play.
    addAsset({ upload_state: "pending" });

    const result = await attachMediaToItem({ mediaAssetId: ASSET_ID, exerciseItemId: ITEM_ID });

    expect(result.ok).toBe(false);
    expect(result.ok === false && result.error).toContain(ASSET_ID);
    expect(adminTables.media_segments).toEqual([]);
    expect(adminTables.exercise_items![0]).toMatchObject({ media_segment_id: null });
  });

  it("attach requires explicit bounds when duration is unknown", async () => {
    addAsset({ upload_state: "ready", duration_ms: null });

    const result = await attachMediaToItem({ mediaAssetId: ASSET_ID, exerciseItemId: ITEM_ID });

    // A wrong `end_ms` plays the wrong span of audio, so the action does not guess when it cannot
    // know: the caller supplies both bounds or neither. Asserted on the reason, not merely on
    // `ok: false` -- guessing `endMs = 0` is refused too, but by the ordering rule, and a test that
    // accepts any refusal would call that a pass.
    expect(result.ok).toBe(false);
    expect(result.ok === false && result.error).toMatch(/both startMs and endMs are required/i);
    expect(adminTables.media_segments).toEqual([]);
  });

  it("attach refuses bounds beyond a known duration", async () => {
    addAsset({ upload_state: "ready", duration_ms: 2000 });

    const result = await attachMediaToItem({
      mediaAssetId: ASSET_ID,
      exerciseItemId: ITEM_ID,
      startMs: 0,
      endMs: 2500,
    });

    expect(result.ok).toBe(false);
    expect(adminTables.media_segments).toEqual([]);
  });

  it("attach refuses an item that does not exist, before writing anything", async () => {
    addAsset({ upload_state: "ready" });

    const result = await attachMediaToItem({
      mediaAssetId: ASSET_ID,
      exerciseItemId: "99999999-9999-4999-8999-999999999999",
    });

    expect(result.ok).toBe(false);
    expect(adminTables.media_segments).toEqual([]);
  });
});

describe("createPlaybackUrl", () => {
  it("a student cannot obtain a playback url for a draft asset", async () => {
    signInAsStudent();
    // Present for the service role, absent from the policy-scoped world: exactly the draft case.
    addAsset({ upload_state: "ready" }, { visibleToSession: false });

    const result = await createPlaybackUrl(ASSET_ID);

    expect(result.ok).toBe(false);

    // The security property, stated as a test: the service role read nothing at all for a row RLS
    // refused. Reading `object_key` first and checking visibility after would return the same
    // message to the caller and pass every other assertion here, because the admin client's answer
    // is not wrong -- it is the wrong client's answer to give.
    expect(presignDownloadUrlMock).not.toHaveBeenCalled();
    expect(queryLog.filter((query) => query.client === "admin")).toEqual([]);
  });

  it("a student can play an asset the policy admits", async () => {
    signInAsStudent();
    addAsset({ upload_state: "ready", duration_ms: 4000 }, { visibleToSession: true });

    const result = await createPlaybackUrl(ASSET_ID);

    // The positive case: without it, "every playback fails" would satisfy the two tests below.
    expect(result).toEqual({
      ok: true,
      url: "https://r2.example/get?sig=secret",
      expiresAt: EXPIRES_AT,
      durationMs: 4000,
    });
  });

  it("every student-facing playback failure returns the same string", async () => {
    signInAsStudent();

    // Three genuinely different reasons -- absent, still uploading, published-chain not reached --
    // that must be indistinguishable to the caller, or asset ids become an enumeration oracle for
    // unpublished exercises.
    addAsset({ id: ASSET_ID, upload_state: "ready" }, { visibleToSession: false });
    const draftAsset = await createPlaybackUrl(ASSET_ID);

    adminTables.media_assets = [];
    addAsset({ id: ASSET_ID, upload_state: "pending" }, { visibleToSession: false });
    const pendingAsset = await createPlaybackUrl(ASSET_ID);

    const missingAsset = await createPlaybackUrl("00000000-0000-4000-8000-000000000000");

    for (const result of [draftAsset, pendingAsset, missingAsset]) {
      expect(result.ok).toBe(false);
      expect(result.ok === false && result.error).toBe(MEDIA_NOT_AVAILABLE);
    }

    expect(draftAsset).toEqual(pendingAsset);
    expect(pendingAsset).toEqual(missingAsset);
  });

  it("a teacher can obtain a playback url for a draft asset", async () => {
    // The `*_staff` policies admit a draft, and staff read `object_key` through the service role
    // exactly as a student does -- never from their own client, which cannot see the column.
    addAsset({ upload_state: "ready", duration_ms: null }, { visibleToSession: true });

    expect(await createPlaybackUrl(ASSET_ID)).toEqual({
      ok: true,
      url: "https://r2.example/get?sig=secret",
      expiresAt: EXPIRES_AT,
      durationMs: null,
    });
    expect(presignDownloadUrlMock).toHaveBeenCalledWith(OBJECT_KEY);

    // The positive half of the ordering: visibility is proved first, and only then is the key read
    // through the role that bypasses the policy.
    expect(queryLog).toEqual([
      { client: "session", table: "media_assets", columns: "id, duration_ms" },
      { client: "admin", table: "media_assets", columns: "object_key" },
    ]);
  });

  it("denies a signed-out caller before touching either client", async () => {
    signOut();
    addAsset({}, { visibleToSession: true });

    await expect(createPlaybackUrl(ASSET_ID)).rejects.toThrow("NEXT_REDIRECT:/login");
    expect(presignDownloadUrlMock).not.toHaveBeenCalled();
  });

  it("rejects a malformed asset id before either client is asked about it", async () => {
    signInAsStudent();
    addAsset({}, { visibleToSession: true });

    const result = await createPlaybackUrl("../../media_assets");

    // Validation rather than a query, so the answer is the specific "that is not an id" rather than
    // either the generic denial (which would be indistinguishable from a draft, and misleading) or
    // the retryable outage message a Postgres 22P02 would have produced. Telling a caller its own
    // string is malformed discloses nothing: a value this branch rejects cannot name a real row.
    expect(result.ok).toBe(false);
    expect(result.ok === false && result.error).toMatch(/not a media asset id/i);
    expect(queryLog).toEqual([]);
    expect(presignDownloadUrlMock).not.toHaveBeenCalled();
  });
});

import { describe, expect, it } from "vitest";

import { MediaValidationError } from "@/lib/media/errors";
import { isAllowedAudioMimeType, type AllowedAudioMimeType } from "@/lib/media/mime";
import { buildMediaObjectKey, isSafeKeySegment, type MediaObjectKey } from "@/lib/media/object-key";

/**
 * The key convention from `phases/phase-02-r2-audio.md`:
 * `courses/{courseSlug}/{skillCode}/{exerciseSlug}/{assetType}/{uuid}.{ext}`.
 *
 * Every assertion in this file is about that string, because it is the one value in the upload
 * pipeline that decides which object in the bucket a teacher's file lands in. A key that escapes
 * its own prefix is a key that overwrites somebody else's audio.
 */
const valid = {
  courseSlug: "b1-preliminary",
  skillCode: "LISTENING",
  exerciseSlug: "listening-dictation-001",
  mimeType: "audio/mpeg" as const,
};

/**
 * A uuid4, spelled out rather than written as "36 hex-or-hyphen characters": that looser form is
 * satisfied by a hand-rolled lowercase generator, while `crypto.randomUUID()` is specified to
 * return a version 4 UUID and the convention says `{uuid}`. The version nibble and the variant
 * nibble are therefore part of the contract rather than decoration.
 *
 * Unanchored, because it is spliced into whole-key patterns below where `^`/`$` belong to the key
 * rather than to this fragment; every use anchors it itself.
 */
const UUID_V4 = "[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";

const DOCUMENTED_KEY = new RegExp(
  `^courses/b1-preliminary/LISTENING/listening-dictation-001/audio/${UUID_V4}\\.mp3$`,
);

/** The three path segments this function interpolates, so a rejection can be tried in each. */
const SEGMENT_FIELDS = ["courseSlug", "skillCode", "exerciseSlug"] as const;

/** Every field the input type is allowed to have. Pinned so a new one cannot slip in. */
const INPUT_FIELDS = ["courseSlug", "skillCode", "exerciseSlug", "mimeType"] as const;

/**
 * `true` only when `A` and `B` are the same set of keys, so both an added and a removed field
 * resolve to `false`. Comparing only one direction would accept an extra field, which is
 * exactly the mistake this test exists to prevent.
 */
type Exact<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

type MediaObjectKeyInput = Parameters<typeof buildMediaObjectKey>[0];

/**
 * The input type's keys, checked against `INPUT_FIELDS` in both directions.
 *
 * The annotation is the assertion: `never` when `Exact` is `false` makes the assignment a
 * compile error, so a field added to or removed from the input type fails `pnpm typecheck`. There
 * is deliberately no `expect` on it — a runtime expectation here could only ever compare a literal
 * `true` with `true`, and if the type changed the file would not compile and Vitest would never
 * run it at all. Vitest cannot see a type; only the compiler can.
 */
const INPUT_KEYS: Exact<keyof MediaObjectKeyInput, (typeof INPUT_FIELDS)[number]> extends true
  ? typeof INPUT_FIELDS
  : never = INPUT_FIELDS;

function withSegment(field: (typeof SEGMENT_FIELDS)[number], value: string): MediaObjectKeyInput {
  return { ...valid, [field]: value };
}

/** The message of the error `run` throws, or `""` if it throws nothing — which fails every caller. */
function messageOf(run: () => unknown): string {
  try {
    run();
    return "";
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

describe("buildMediaObjectKey", () => {
  it("builds the documented shape", () => {
    expect(buildMediaObjectKey(valid)).toMatch(DOCUMENTED_KEY);
  });

  it("generates a distinct uuid each call", () => {
    // The asset row is created before the bytes are uploaded and `media_assets.object_key` is
    // UNIQUE, so a key derived from the slug rather than minted would make a retry — a new sign
    // for the same exercise after a connection dropped — collide with the row that already
    // exists. Comparing the filenames rather than the whole keys proves the uuid is the only
    // part that moves.
    const [firstPrefix, firstFile] = buildMediaObjectKey(valid).split("/audio/");
    const [secondPrefix, secondFile] = buildMediaObjectKey(valid).split("/audio/");

    expect(firstPrefix).toBe(secondPrefix);
    expect(firstFile).not.toBe(secondFile);
  });

  it("derives the extension from the mime type", () => {
    // Both mp3 spellings have to land on `.mp3`: the extension is what a browser and a CDN read
    // to decide how to play the object, and it comes from the allowlisted type, never from the
    // client's filename.
    const expected = [
      { mimeType: "audio/mpeg", extension: "mp3" },
      { mimeType: "audio/mp3", extension: "mp3" },
      { mimeType: "audio/wav", extension: "wav" },
    ] as const satisfies ReadonlyArray<{ mimeType: AllowedAudioMimeType; extension: string }>;

    for (const { mimeType, extension } of expected) {
      const [prefix, fileName] = buildMediaObjectKey({ ...valid, mimeType }).split("/audio/");

      expect(prefix, `expected ${mimeType} to keep the documented prefix`).toBe(
        "courses/b1-preliminary/LISTENING/listening-dictation-001",
      );
      expect(fileName, `expected ${mimeType} to yield .${extension}`).toMatch(
        new RegExp(`^${UUID_V4}\\.${extension}$`),
      );
    }
  });

  it("ignores any client filename", () => {
    // The input is assembled through a variable rather than written inline, which defeats the
    // excess-property check on purpose: the claim under test is that an unexpected `fileName`
    // cannot reach the key, not that TypeScript would have complained about it.
    const withClientFilename = { ...valid, fileName: "Part 1-Test1-PET Test.mp3" };

    const key = buildMediaObjectKey(withClientFilename);

    expect(key).not.toContain("Part 1-Test1-PET");
    expect(key).toMatch(DOCUMENTED_KEY);

    // The fixture stands for the client's input, so it carries no filename either. This is the
    // half of the claim `pnpm test` can see; `INPUT_KEYS` above is the other half, and only
    // `pnpm typecheck` enforces that one.
    expect(Object.keys(valid)).toEqual(INPUT_KEYS);
  });

  it("rejects parent traversal in the course slug", () => {
    expect(isSafeKeySegment("..")).toBe(false);
    expect(() => buildMediaObjectKey(withSegment("courseSlug", ".."))).toThrow(MediaValidationError);

    // The message names the field: a teacher who mistyped one of three identifiers cannot tell
    // which from the message otherwise, and this is the only feedback they get before the upload
    // fails.
    expect(() => buildMediaObjectKey(withSegment("courseSlug", ".."))).toThrow(/courseSlug/);
  });

  it("rejects traversal hidden mid-segment", () => {
    // Only a whole `..` *segment* is traversal. Dots inside a slug are legitimate, so a rule
    // such as "reject anything containing `..`" would reject real content — the database check
    // `media_assets_object_key_safe` draws the same line with `(^|/)\.\.(/|$)`. This case is the
    // one a stricter-looking regex gets wrong.
    expect(isSafeKeySegment("a..b")).toBe(true);
    expect(buildMediaObjectKey(withSegment("exerciseSlug", "a..b"))).toMatch(
      new RegExp(`/a\\.\\.b/audio/${UUID_V4}\\.mp3$`),
    );

    // A slash inside the value would split it into two segments, and the second one is `..`.
    for (const exerciseSlug of ["a/../b", "a/..", "../a"]) {
      const attempt = () => buildMediaObjectKey(withSegment("exerciseSlug", exerciseSlug));

      expect(attempt, `expected ${JSON.stringify(exerciseSlug)} to be rejected`).toThrow(
        MediaValidationError,
      );
    }
  });

  it("rejects a slash in any segment", () => {
    // A `/` is the only character that would add a path level, so it is rejected everywhere
    // rather than only in the first position.
    for (const field of SEGMENT_FIELDS) {
      expect(() => buildMediaObjectKey(withSegment(field, "a/b")), `expected a slash in ${field}`).toThrow(
        MediaValidationError,
      );
    }
  });

  it("rejects a backslash", () => {
    // R2 keys are `/`-separated and a backslash is an ordinary character, but Windows tooling,
    // a proxy or a log viewer will happily treat `a\b` as a path. Keeping it out of a key costs
    // nothing, since no slug needs one.
    expect(isSafeKeySegment("a\\b")).toBe(false);

    for (const field of SEGMENT_FIELDS) {
      expect(() => buildMediaObjectKey(withSegment(field, "a\\b"))).toThrow(MediaValidationError);
    }
  });

  it("rejects a leading slash", () => {
    // `/a` as the first segment would make the key absolute and escape the `courses/` prefix
    // entirely; in either later position it adds a path level. There is no position where a
    // leading slash is useful, so it is refused in all three.
    for (const field of SEGMENT_FIELDS) {
      expect(() => buildMediaObjectKey(withSegment(field, "/a")), `expected /a in ${field}`).toThrow(
        MediaValidationError,
      );
    }
  });

  it("rejects a leading dot", () => {
    // Rejected for having no purpose, not because dots are forbidden — `a..b` above is fine. A
    // leading dot gives every later reader of this key a `.` or `..` to misread, and none of the
    // three fields legitimately starts with one.
    expect(isSafeKeySegment(".hidden")).toBe(false);
    expect(() => buildMediaObjectKey(withSegment("exerciseSlug", ".hidden"))).toThrow(
      MediaValidationError,
    );
  });

  it("rejects empty and whitespace segments", () => {
    // An empty segment produces `courses//…`, which reads as a different path to anything that
    // splits the key, and whitespace is invisible in a log line or a URL bar.
    for (const field of SEGMENT_FIELDS) {
      for (const value of ["", " ", "a b"]) {
        const attempt = () => buildMediaObjectKey(withSegment(field, value));

        expect(attempt, `expected ${JSON.stringify(value)} in ${field} to be rejected`).toThrow(
          MediaValidationError,
        );
      }
    }
  });

  it("rejects control characters and newlines", () => {
    // A newline in a key turns one log record into two, and NUL has truncated C-based readers
    // since forever. Neither character is in the segment pattern, so the answer is a rejection
    // rather than a sanitised value: quietly rewriting an identifier would mean the key no
    // longer matched the row it was built from.
    for (const field of SEGMENT_FIELDS) {
      for (const value of ["a\nb", "a\tb", "a\u0000b"]) {
        const attempt = () => buildMediaObjectKey(withSegment(field, value));

        expect(attempt, `expected ${JSON.stringify(value)} in ${field} to be rejected`).toThrow(
          MediaValidationError,
        );
      }
    }
  });

  it("rejects a percent sign in any segment", () => {
    // What this pins is the *pattern's* behaviour: a `%` is not in `[A-Za-z0-9._-]`, so it never
    // survives, in any field. That is the whole reason `%2e%2e` and `a%2Fb` cannot reach a key —
    // the presigner percent-encodes the key and R2 decodes it when it checks the signature, so an
    // encoded traversal is the shape a traversal would take after a round trip through a URL.
    // It does not cover the explicit `value.includes("%")` guard, which is unreachable while the
    // pattern stays as it is; see `isSafeKeySegment` for why that guard is kept anyway.
    expect(isSafeKeySegment("%2e%2e")).toBe(false);
    expect(isSafeKeySegment("a%2Fb")).toBe(false);

    for (const field of SEGMENT_FIELDS) {
      for (const value of ["%2e%2e", "a%2Fb"]) {
        const attempt = () => buildMediaObjectKey(withSegment(field, value));

        expect(attempt, `expected ${JSON.stringify(value)} in ${field} to be rejected`).toThrow(
          MediaValidationError,
        );
      }
    }
  });

  it("rejects an over-long segment", () => {
    // 64 characters is a bound this application chose, not an R2 limit: every real course slug,
    // skill code and exercise slug is well under twenty characters, so the cap exists to stop a
    // pasted paragraph becoming part of a key and of every log line that mentions it. One
    // character more than the bound is rejected, so the boundary is pinned rather than implied.
    expect(isSafeKeySegment("a".repeat(64))).toBe(true);
    expect(isSafeKeySegment("a".repeat(65))).toBe(false);

    for (const field of SEGMENT_FIELDS) {
      expect(() => buildMediaObjectKey(withSegment(field, "a".repeat(65)))).toThrow(
        MediaValidationError,
      );
    }
  });

  it("rejects a mime type outside the allowlist", () => {
    // The parameter is typed `AllowedAudioMimeType`, but a type is erased when the process
    // starts. The cast below is the point, not a shortcut: it stands in for a value that arrived
    // through an untyped request body or through a caller who believed it was already checked.
    // Without the runtime guard, `EXTENSION_BY_MIME_TYPE["audio/ogg"]` is `undefined` and the
    // template literal writes `{uuid}.undefined` into the key — which no clause of
    // `media_assets_object_key_safe` objects to, so the row would exist and could never be served.
    const disallowed = "audio/ogg" as AllowedAudioMimeType;

    expect(isAllowedAudioMimeType(disallowed)).toBe(false);
    expect(() => buildMediaObjectKey({ ...valid, mimeType: disallowed })).toThrow(
      MediaValidationError,
    );

    // Pinned separately so this case cannot be satisfied by some other guard rejecting the
    // input: it is the mime allowlist that has to be what stops it.
    expect(() => buildMediaObjectKey({ ...valid, mimeType: disallowed })).toThrow(
      /not an accepted audio type/,
    );
  });

  it("never echoes the rejected value into the message", () => {
    // The message reaches both a teacher and a log line, and the rejected value is arbitrary
    // caller-supplied text. A newline in it would split one log record into two, a NUL has
    // truncated C-based readers since forever, and a pasted paragraph would land in the log
    // whole — the very input the 64-character bound exists to keep out of the key. The message
    // already states the complete rule, so the value adds nothing a teacher can act on.
    const noisy = ["..", "a\nFORGED LOG LINE", "a\u0000b", "b".repeat(500)];

    for (const value of noisy) {
      const message = messageOf(() => buildMediaObjectKey(withSegment("courseSlug", value)));

      expect(message, `expected ${JSON.stringify(value)} to be rejected`).toContain("courseSlug");
      expect(message, `expected no echo of ${JSON.stringify(value)}`).not.toContain(value);
      expect(message).not.toContain("\n");
      expect(message).not.toContain("\u0000");
      expect(message.length).toBeLessThan(200);
    }
  });

  it("brands the key so a plain string cannot stand in for it", () => {
    // Task 4 presigns with `MediaObjectKey`, so the brand is the only thing between a key read
    // from a request body and a signed URL for it. This assertion is type-only: Vitest cannot see
    // a type, and `pnpm typecheck` is what enforces it — the `@ts-expect-error` fails the build if
    // the assignment ever starts compiling. At runtime the brand is erased, which is what the
    // expectation below records: it documents that the protection is compile-time only.
    // @ts-expect-error -- a plain string is not a MediaObjectKey.
    const keyFromARequestBody: MediaObjectKey = "courses/attacker/chosen/path.mp3";

    expect(keyFromARequestBody).toBe("courses/attacker/chosen/path.mp3");
  });
});

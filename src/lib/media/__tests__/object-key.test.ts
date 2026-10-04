import { describe, expect, it } from "vitest";

import { MediaValidationError } from "@/lib/media/errors";
import type { AllowedAudioMimeType } from "@/lib/media/mime";
import { buildMediaObjectKey, isSafeKeySegment } from "@/lib/media/object-key";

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

const DOCUMENTED_KEY = /^courses\/b1-preliminary\/LISTENING\/listening-dictation-001\/audio\/[0-9a-f-]{36}\.mp3$/;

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

function withSegment(field: (typeof SEGMENT_FIELDS)[number], value: string): MediaObjectKeyInput {
  return { ...valid, [field]: value };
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
        new RegExp(`^[0-9a-f-]{36}\\.${extension}$`),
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
    // half of the claim `pnpm test` can see; the type check below is the other half.
    expect(Object.keys(valid)).toEqual([...INPUT_FIELDS]);

    // The other half of the claim is about the parameter type, and only `pnpm typecheck` can
    // check a type: an added or renamed field — a filename among them — resolves the conditional
    // to `false`, which stops the initialiser compiling. The runtime assertion keeps the case in
    // `pnpm test` as well, so it is not reported by the compiler alone.
    const inputAdmitsNoFileName: Exact<keyof MediaObjectKeyInput, (typeof INPUT_FIELDS)[number]> = true;

    expect(inputAdmitsNoFileName).toBe(true);
  });

  it("rejects parent traversal in the course slug", () => {
    expect(isSafeKeySegment("..")).toBe(false);
    expect(() => buildMediaObjectKey(withSegment("courseSlug", ".."))).toThrow(MediaValidationError);

    // The message names the field as well as the value: a teacher who mistyped one of three
    // identifiers cannot tell which from the rejected text, and this is the only feedback they
    // get before the upload fails.
    expect(() => buildMediaObjectKey(withSegment("courseSlug", ".."))).toThrow(/courseSlug/);
  });

  it("rejects traversal hidden mid-segment", () => {
    // Only a whole `..` *segment* is traversal. Dots inside a slug are legitimate, so a rule
    // such as "reject anything containing `..`" would reject real content — the database check
    // `media_assets_object_key_safe` draws the same line with `(^|/)\.\.(/|$)`. This case is the
    // one a stricter-looking regex gets wrong.
    expect(isSafeKeySegment("a..b")).toBe(true);
    expect(buildMediaObjectKey(withSegment("exerciseSlug", "a..b"))).toMatch(
      /\/a\.\.b\/audio\/[0-9a-f-]{36}\.mp3$/,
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

  it("rejects a url-encoded traversal", () => {
    // The presigner percent-encodes the key and R2 decodes it when it checks the signature, so a
    // segment carrying `%2e%2e` or `%2f` is the shape an encoded traversal takes once it has
    // passed through a URL. Refusing `%` removes the possibility rather than relying on the
    // encoding being symmetric.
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
});

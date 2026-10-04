import { describe, expect, it } from "vitest";

import { MediaValidationError } from "@/lib/media/errors";
import { MAX_UPLOAD_BYTES } from "@/lib/media/limits";
import {
  ALLOWED_AUDIO_MIME_TYPES,
  assertAllowedAudioMimeType,
  assertUploadSizeWithinLimit,
  extensionForMimeType,
  isAllowedAudioMimeType,
} from "@/lib/media/mime";

/** The message of the error `run` throws, or `""` if it throws nothing — which fails every caller. */
function messageOf(run: () => unknown): string {
  try {
    run();
    return "";
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

describe("ALLOWED_AUDIO_MIME_TYPES", () => {
  it("allows exactly three mime types", () => {
    expect(ALLOWED_AUDIO_MIME_TYPES).toEqual(["audio/mpeg", "audio/mp3", "audio/wav"]);

    // The guard is the only entry point later tasks call, so it is pinned to the tuple here:
    // a second hand-written list inside the guard would satisfy the assertion above while
    // accepting types the presigner cannot sign.
    for (const allowed of ALLOWED_AUDIO_MIME_TYPES) {
      expect(isAllowedAudioMimeType(allowed)).toBe(true);
    }
  });
});

describe("extensionForMimeType", () => {
  it("maps mp3 variants to mp3", () => {
    expect(extensionForMimeType("audio/mpeg")).toBe("mp3");
    expect(extensionForMimeType("audio/mp3")).toBe("mp3");
  });

  it("maps wav to wav", () => {
    expect(extensionForMimeType("audio/wav")).toBe("wav");
  });
});

describe("assertAllowedAudioMimeType", () => {
  it("rejects disallowed mime types", () => {
    const disallowed = ["audio/ogg", "audio/mp4", "video/mp4", "text/plain", ""];

    for (const mimeType of disallowed) {
      const attempt = () => assertAllowedAudioMimeType(mimeType);

      expect(attempt, `expected ${JSON.stringify(mimeType)} to be rejected`).toThrow(MediaValidationError);
    }
  });

  it("rejects mime types with parameters", () => {
    // Some browsers append `; charset=` to a file's type. Normalising before comparison would
    // accept a string the presigner later fails to match, so the allowlist compares exactly.
    const parameterised = "audio/mpeg; charset=binary";

    expect(isAllowedAudioMimeType(parameterised)).toBe(false);
    expect(() => assertAllowedAudioMimeType(parameterised)).toThrow(MediaValidationError);
  });

  it("echoes the value bounded and free of control characters", () => {
    // The value is echoed because "the browser reported audio/ogg" is the first step in fixing an
    // upload, but it is caller-supplied text headed for a log line, so it is escaped and cut. A
    // newline here would split one log record into two -- the same hazard the object-key messages
    // refuse outright -- and a pasted paragraph would push the list of accepted types, which is
    // the part a teacher actually needs, out of view.
    const withNewline = messageOf(() => assertAllowedAudioMimeType("audio/mpeg;\ncharset=binary"));
    const withNul = messageOf(() => assertAllowedAudioMimeType("audio/mpeg\u0000; charset=binary"));
    const overLong = messageOf(() => assertAllowedAudioMimeType(`audio/${"x".repeat(500)}`));

    for (const message of [withNewline, withNul, overLong]) {
      expect(message).not.toContain("\n");
      expect(message).not.toContain("\u0000");
      expect(message.split("\n")).toHaveLength(1);

      // The two static parts survive, so no future edit can quietly truncate the guidance away.
      expect(message).toContain(ALLOWED_AUDIO_MIME_TYPES.join(", "));
      expect(message).toContain('"; charset="');
    }

    // A control character is shown as a `\uXXXX` escape rather than dropped, so the teacher still
    // sees that one was there and the message cannot be mistaken for a differently-spelled real
    // type -- dropping `audio/mp<LF>eg` would print `audio/mpeg`, which is an allowed one.
    expect(withNewline).toContain("\\u000a");
    expect(withNul).toContain("\\u0000");

    // Cut, with a visible mark that it was cut: a teacher must not read a truncated value as the
    // whole one.
    expect(overLong).toContain("…");
    expect(overLong).not.toContain("x".repeat(100));
    expect(overLong.length).toBeLessThan(200);

    // Nothing a browser plausibly reports gets cut at all, which is the point of a limit chosen
    // for MIME types rather than for arbitrary input.
    const realistic = messageOf(() => assertAllowedAudioMimeType('audio/mpeg; codecs="a b c"'));

    expect(realistic).not.toContain("…");
    expect(realistic).toContain('audio/mpeg; codecs="a b c"');
  });
});

describe("assertUploadSizeWithinLimit", () => {
  it("accepts the size at the cap", () => {
    expect(() => assertUploadSizeWithinLimit(MAX_UPLOAD_BYTES)).not.toThrow();
  });

  it("rejects one byte over the cap", () => {
    expect(() => assertUploadSizeWithinLimit(MAX_UPLOAD_BYTES + 1)).toThrow(MediaValidationError);
  });

  it("rejects non-integer and negative sizes", () => {
    // A fractional or negative byte count is nonsense rather than a rounding case: `file.size`
    // is always a whole number, so anything else means the caller is not reporting a real file.
    for (const sizeBytes of [-1, 1.5, Number.NaN]) {
      expect(() => assertUploadSizeWithinLimit(sizeBytes), `expected ${sizeBytes} to be rejected`).toThrow(
        MediaValidationError,
      );
    }
  });

  it("names the cap in the message", () => {
    // The teacher is the only reader of this message and has to be able to fix the problem
    // without guessing the limit, so the cap is stated rather than merely enforced.
    expect(() => assertUploadSizeWithinLimit(MAX_UPLOAD_BYTES + 1)).toThrow(/10 MB/);
  });
});

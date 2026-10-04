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
import { describe, expect, it } from "vitest";
import { MAX_IMAGE_UPLOAD_BYTES } from "@/lib/media/limits";
import {
  ALLOWED_IMAGE_MIME_TYPES,
  assertAllowedImageMimeType,
  assertImageUploadSizeWithinLimit,
  isAllowedAudioMimeType,
  isAllowedImageMimeType,
} from "@/lib/media/mime";
import { buildImageObjectKey } from "@/lib/media/object-key";

describe("private R2 image validation", () => {
  it("keeps audio and image allowlists strictly disjoint", () => {
    for (const mime of ALLOWED_IMAGE_MIME_TYPES) {
      expect(isAllowedImageMimeType(mime)).toBe(true);
      expect(isAllowedAudioMimeType(mime)).toBe(false);
    }
    expect(isAllowedImageMimeType("audio/mpeg")).toBe(false);
    expect(isAllowedImageMimeType("image/svg+xml")).toBe(false);
    expect(() => assertAllowedImageMimeType("image/gif")).toThrow(/not an accepted image type/);
  });

  it("enforces the image upload size limit", () => {
    expect(() => assertImageUploadSizeWithinLimit(MAX_IMAGE_UPLOAD_BYTES)).not.toThrow();
    expect(() => assertImageUploadSizeWithinLimit(MAX_IMAGE_UPLOAD_BYTES + 1)).toThrow(/5 MB or smaller/);
    expect(() => assertImageUploadSizeWithinLimit(-1)).toThrow(/whole number/);
    expect(() => assertImageUploadSizeWithinLimit(Number.NaN)).toThrow(/whole number/);
  });

  it("builds a validated /images/ object key", () => {
    const key = buildImageObjectKey({
      courseSlug: "b1-preliminary",
      skillCode: "LISTENING",
      exerciseSlug: "listening-test-01",
      mimeType: "image/webp",
    });
    expect(key).toMatch(/^courses\/b1-preliminary\/LISTENING\/listening-test-01\/images\/[0-9a-f-]+\.webp$/);
  });
});

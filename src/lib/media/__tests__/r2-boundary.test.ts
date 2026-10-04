import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import type { MediaObjectKey } from "@/lib/media/object-key";
// Type-only on purpose. `typeof` needs the declaration, not the value, and importing the module for
// real would pull the S3 SDK and `getServerEnv()` into a suite that CI runs with placeholder
// credentials. The walk below reads `storage.ts` as text, which needs no import at all.
import type {
  deleteObject,
  headObject,
  presignDownloadUrl,
  presignUploadUrl,
} from "@/lib/media/storage";

/**
 * R2 credentials are the secret this application cannot afford to leak: a leaked key can read and
 * overwrite every object in the bucket, including another teacher's unpublished audio, and unlike a
 * session token it cannot be rotated per user. Nothing in the type system stops a `"use client"`
 * module from importing `storage.ts`, and Next.js would ship the credentials to the browser inside
 * the bundle rather than throw. So this file checks it as text.
 *
 * The three walk tests are the same discipline as `src/lib/supabase/__tests__/admin-boundary.test.ts`
 * — the service role key bypasses RLS, the R2 key bypasses the bucket's privacy — and they are cheap
 * enough to keep for the life of the project.
 */

/** Every module that can reach an R2 credential. Either import is equally fatal. */
const R2_MODULES = ["@/lib/r2/client", "@/lib/media/storage"] as const;

/**
 * The env variable prefix, checked as a prefix rather than as four separate names.
 *
 * `getServerEnv()` validates `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` and
 * `R2_BUCKET_NAME`, and a fifth R2 variable added next year must be caught without editing this
 * test. The cost of the looser match is a false positive on an unrelated identifier that happens to
 * start with `R2_`, which is a far cheaper mistake to make than a missing check.
 */
const R2_ENV_PREFIX = "R2_";

/**
 * `true` only when `A` and `B` are mutually assignable.
 *
 * One direction is not enough: `MediaObjectKey extends string`, so a check written as
 * `Parameters<typeof deleteObject>[0] extends string` would keep passing after someone branded the
 * parameter, and the one thing worth asserting about the deliberate exception is that it stays a
 * plain `string`.
 *
 * The three branded parameters are *not* checked this way. Comparing them to `MediaObjectKey` here
 * is redundant with the `@ts-expect-error` lines below, and worse, aggregating three of these
 * results with `&` looks like it works and does not: TypeScript reduces `true & false` to `never`,
 * and `never extends true` is true, so a widened parameter would pass a combined check silently.
 * Each `@ts-expect-error` stands on its own and each names the parameter it protects.
 */
type Exact<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

/**
 * `deleteObject` is pinned to a plain `string` so the asymmetry with the other three is recorded as
 * a decision rather than looking like an oversight: test cleanup deletes keys it read from a
 * listing, which this module never minted, and branding the parameter would only move a cast into
 * the cleanup path while protecting nothing.
 */
const DELETE_TAKES_PLAIN_STRING: Exact<Parameters<typeof deleteObject>[0], string> extends true
  ? true
  : never = true;

/**
 * The module the two checks below read as text.
 *
 * Spelled as a path rather than picked out of the walk above, so that renaming or moving it fails
 * the suite loudly with `ENOENT` instead of quietly leaving the console check reading some other
 * file — the failure mode the first walk test exists to rule out, reached by a different route.
 */
const STORAGE_MODULE = join(process.cwd(), "src", "lib", "media", "storage.ts");

/**
 * The mirror half of the same boundary.
 *
 * Spelled as a path for the same reason as `STORAGE_MODULE`: a rename or a move must fail loudly
 * with `ENOENT` rather than quietly turn this check into a read of some other file. That is also
 * what keeps it from passing vacuously before `register.ts` exists.
 */
const REGISTER_MODULE = join(process.cwd(), "src", "lib", "media", "register.ts");

/**
 * The teacher's two audio client components, spelled out as paths rather than picked out of the walk.
 *
 * The point of spelling them is existence, not coverage -- the credentials themselves are refused by
 * the two tree sweeps elsewhere, which is stated plainly in the test below rather than implied. Read
 * directly, a renamed or moved component fails with `ENOENT` naming the file.
 *
 * A plain substring match rather than a call match, unlike `CONSOLE_CALL` below. A comment that
 * names the variable to say why it must not be read is exactly the kind of comment worth writing,
 * and this check has no way to tell it from the read -- so the convention in those two files is to
 * refer to "the service role key" in prose and never to spell the variable.
 */
const AUDIO_CLIENT_COMPONENTS = [
  join(process.cwd(), "src", "app", "(teacher)", "teacher", "audio", "upload-form.tsx"),
  join(process.cwd(), "src", "app", "(teacher)", "teacher", "audio", "attach-form.tsx"),
] as const;

/**
 * The service-role env var name.
 *
 * Spelled in full because this file is not itself checked: the ban is on client components, and a
 * test that could not name the thing it bans would be a worse test.
 */
const SERVICE_ROLE_ENV = "SUPABASE_SERVICE_ROLE_KEY";

/**
 * A console call in any of its spellings.
 *
 * Matched as a call rather than as the bare word `console` because the point is what the module
 * emits, not the word: a comment explaining why it must not log is allowed to say so. The optional
 * whitespace keeps `console . log(` from being a way around it, and the alternation is the
 * spellings the SDK, a logger wrapper or a debugger produce.
 */
const CONSOLE_CALL = /\bconsole\s*\.\s*(?:log|info|warn|error|debug|trace|dir|table)\s*\(/;

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      walk(full, out);
    } else if (/\.tsx?$/.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

function isClientComponent(source: string): boolean {
  return /^\s*(["'])use client\1/m.test(source);
}

describe("r2 boundary", () => {
  const files = walk(join(process.cwd(), "src"));

  it("finds client components to check", () => {
    // Without this the two tests below pass vacuously whenever the walk finds nothing at all — a
    // renamed directory, a throw swallowed into an empty list, a glob that no longer matches — and
    // an empty offender list is indistinguishable from a clean result.
    const clientFiles = files.filter((f) => isClientComponent(readFileSync(f, "utf8")));
    expect(clientFiles.length).toBeGreaterThan(0);
  });

  it("no client component imports the R2 client", () => {
    const offenders: string[] = [];

    for (const file of files) {
      const source = readFileSync(file, "utf8");
      if (isClientComponent(source) && R2_MODULES.some((m) => source.includes(m))) {
        offenders.push(file.replace(process.cwd(), ""));
      }
    }

    expect(offenders).toEqual([]);
  });

  it("no client component references an R2 env var", () => {
    // A second route to the same credential that does not go through `@/lib/r2/client`: a literal
    // `process.env.R2_SECRET_ACCESS_KEY`, or a component that takes the bucket name as a prop from
    // a server component. Naming the modules above cannot see either.
    const offenders: string[] = [];

    for (const file of files) {
      const source = readFileSync(file, "utf8");
      if (isClientComponent(source) && source.includes(R2_ENV_PREFIX)) {
        offenders.push(file.replace(process.cwd(), ""));
      }
    }

    expect(offenders).toEqual([]);
  });

  it("presigns and heads only for a branded key, so a request-body string cannot reach the signer", () => {
    // `MediaObjectKey` is the whole reason these three parameters are not `string`. A teacher-facing
    // action reads its key from a row, but a key that arrived in a request body is an ordinary
    // `string`, and widening the parameter would let it be presigned without a cast — leaving the
    // builder's validation as the only thing between a caller and another course's audio.
    expect(DELETE_TAKES_PLAIN_STRING).toBe(true);

    const minted = "courses/b1-preliminary/LISTENING/listening-dictation-001/audio/x.mp3";
    const branded: MediaObjectKey = minted as MediaObjectKey;

    const forUpload: Parameters<typeof presignUploadUrl>[0] = branded;
    const forDownload: Parameters<typeof presignDownloadUrl>[0] = branded;
    for (const accepted of [forUpload, forDownload]) {
      expect(accepted).toBe(minted);
    }

    // A key read straight out of a parsed request body, in the position each of the three occupies.
    // None of these compiles, and `@ts-expect-error` is what fails the build the moment one starts
    // to: it becomes an "unused directive" error the instant the parameter accepts a plain string.
    // This is the only assertion in the file that Vitest cannot see — the expectations after it
    // record that the brand is erased at runtime, so the protection is the compiler and nothing
    // else, and a reader looking only at `pnpm test` should know that.
    // @ts-expect-error -- a plain string is not a MediaObjectKey.
    const uploadKey: Parameters<typeof presignUploadUrl>[0] = minted;
    // @ts-expect-error -- a plain string is not a MediaObjectKey.
    const downloadKey: Parameters<typeof presignDownloadUrl>[0] = minted;
    // @ts-expect-error -- a plain string is not a MediaObjectKey.
    const headKey: Parameters<typeof headObject>[0] = minted;

    // `headObject` is included because it is the one that reads the object back: a key a caller
    // chose would let it ask for the length and content type of any object in the bucket.
    expect([uploadKey, downloadKey, headKey]).toEqual([minted, minted, minted]);

    // The exception, exercised so that a future reader sees the two shapes side by side rather than
    // inferring the rule from a comment.
    const cleanupKey: Parameters<typeof deleteObject>[0] = minted;
    expect(cleanupKey).toBe(minted);
  });

  it("writes nothing to the console", () => {
    // A presigned URL is a bearer token: it authorises exactly the operation it was signed for,
    // with none of this application's authorization. One that reaches a log line is in backups,
    // error trackers and a terminal scrollback from that moment on, and the only revocation is
    // waiting out the TTL. No type and no import will notice a console call left behind while
    // debugging a signature, so it is checked as text — the same trade the two R2_* tests above
    // make, and for the same reason: the failure is invisible until it is exploited.
    expect(CONSOLE_CALL.test(readFileSync(STORAGE_MODULE, "utf8"))).toBe(false);
  });

  it("keeps the database module free of R2", () => {
    // The boundary is mutual, and only one half of it was enforced. `storage.ts` is the sole module
    // that may touch the bucket; `register.ts` is the sole module that may touch the database. Both
    // were prose until now, and prose rots silently — a `headObject` call added to
    // `attachAssetToItem` to "just check the size" would compile, pass every other test here, and
    // leave the R2 boundary unreadable in the import graph that used to be the proof.
    //
    // Checked as text, like the console check: an import edge is visible, but a boundary stated only
    // in a comment above a function is not, and the comment is what a future edit reads first. The
    // module names are matched with their `@/` alias so a comment naming `storage.ts` in prose is
    // not mistaken for an import.
    const source = readFileSync(REGISTER_MODULE, "utf8");

    for (const r2Module of R2_MODULES) {
      expect(source.includes(r2Module), `register.ts must not import ${r2Module}`).toBe(false);
    }
  });

  it("no teacher audio client component names a credential", () => {
    // This guards nothing the two tree sweeps do not already guard, and it is worth being straight
    // about that rather than dressing it up:
    //
    // - `admin-boundary.test.ts` already refuses `SUPABASE_SERVICE_ROLE_KEY` in every client
    //   component in `src`;
    // - the "no client component references an R2 env var" walk above already refuses `R2_` in every
    //   client component in `src`.
    //
    // So a violation here would already fail a test, and an earlier version of this comment claimed
    // it added the service-role name specifically to these two files. It did not, and the claim was
    // worse than useless: it would have led a future reader to believe the audio page had dedicated
    // credential coverage and to delete one of the sweeps as redundant.
    //
    // What it does add is narrower and real. The sweeps are only as good as the walk that finds the
    // client components, and both of them pass vacuously if that walk returns nothing -- which the
    // "finds client components" test above partially covers, but only for emptiness, not for a walk
    // that finds files while missing these two specifically. Spelling the two paths out and reading
    // them directly means a rename or a move fails loudly with `ENOENT` naming the file, instead of
    // the audio page quietly dropping out of a directory listing that no longer matches. Two real
    // files are therefore pinned to exist, which is the actual guarantee.
    const offenders: string[] = [];

    for (const file of AUDIO_CLIENT_COMPONENTS) {
      const source = readFileSync(file, "utf8");
      for (const secret of [SERVICE_ROLE_ENV, R2_ENV_PREFIX]) {
        if (source.includes(secret)) offenders.push(`${file.replace(process.cwd(), "")} (${secret})`);
      }
    }

    expect(offenders).toEqual([]);
  });
});

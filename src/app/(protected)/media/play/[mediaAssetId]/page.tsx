import Link from "next/link";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { requireAuth } from "@/lib/auth/require-auth";
import { createPlaybackUrl } from "@/lib/media/actions";

/**
 * `/media/play/[mediaAssetId]` — plays one recording, or says why it cannot.
 *
 * This page is deliberately the whole of playback in Phase 02. It is not an exercise page: an
 * exercise with its items and its audio is Phase 03's job, and this route exists now because the
 * upload → attach → play chain has to be reachable from the application rather than only from a
 * test (spec §4.4).
 *
 * The authorization model is worth stating as a property of *this file's size*, not of a comment:
 * there is no access check here at all. `createPlaybackUrl` calls `findVisibleAsset` on the
 * cookie-scoped client, the §8.1 policy answers, and zero rows is the denial (spec §4.4 step 2). A
 * second rule written here — "and it must belong to a published exercise", say — would be the same
 * rule in a second place, free to drift, and would leak the one thing the policy is careful not to
 * leak: a page that can distinguish "not yours" from "does not exist" turns a media asset id into
 * an enumeration oracle for unpublished exercises (spec §9). So the only failure this page can
 * report is the one the action already collapsed into a single sentence.
 *
 * Which is also why the error branch below renders `error` verbatim. The action has already
 * decided what a given caller may be told; a page that reworded it, or added its own sentence
 * beside it, would be re-deciding the audience question a second time.
 */
export default async function MediaPlaybackPage({
  params,
}: PageProps<"/media/play/[mediaAssetId]">) {
  // Before `params` is read and before anything is signed, because that is the order every other
  // entry point in this feature uses and it is not a style preference: a signed-out visitor must
  // cost no database query and no R2 signature. `redirect` signals by throwing, so the lines below
  // run only for a session that exists.
  //
  // No `returnTo`, deliberately. `requireAuth` would append `?next=…`, and nothing in this
  // application reads that parameter — the login page takes no query string — so it would put a
  // link back to a presigned-URL route into a URL bar for no benefit. It is also the one query
  // parameter this route must never grow: see the note on `searchParams` in `require-auth.ts`.
  await requireAuth();

  const { mediaAssetId } = await params;
  const playback = await createPlaybackUrl(mediaAssetId);

  // `durationMs` is deliberately not rendered. The action returns it because Phase 03's exercise
  // page needs it for a scrubber, and spec §4.2 makes it a browser-measured hint that nothing
  // verifies. Printing it here would either claim a length the server never checked — the mistake
  // `upload-form.tsx` already documents — or need a paragraph explaining why it is not
  // trustworthy, which is more copy than a player showing its own duration needs.

  // Built from the id, escaped into a single path segment. The id is not known to be a UUID when
  // the action has refused it, so an unescaped interpolation would put a value containing `/`, `?`
  // or `..` into an `href` and turn "fetch this again" into "go somewhere else".
  // `encodeURIComponent` cannot make the href leave this origin — the path is fixed before the id
  // is appended — so the Refresh control is safe on the one branch where the id is unvalidated.
  const refreshHref = `/media/play/${encodeURIComponent(mediaAssetId)}`;

  return (
    <div className="flex flex-1 flex-col items-center px-6 py-16">
      <div className="w-full max-w-2xl space-y-6">
        <Card>
          <CardHeader>
            <CardTitle role="heading" aria-level={1}>
              Recording
            </CardTitle>
            <CardDescription>
              The audio attached to an exercise item. The player fetches it through a link that
              stops working after a few minutes, so use Refresh below if playback stops.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {playback.ok ? (
              <>
                {/* `src` is a presigned URL, and putting it here is the point: the bucket is
                    private, so a media element can only reach the bytes through a signed URL
                    (spec §1). It is a bearer token, which is why this is the only place one is
                    ever rendered — never in visible copy a teacher could select and paste
                    somewhere, never in a log line, never in a row.

                    `preload="metadata"` rather than leaving it at the browser's default, because
                    the duration is what makes this page verifiable: Task 9's E2E asserts that
                    `audio.duration > 0` after polling, and a player that has not been asked for
                    metadata reports `NaN` until it is. Asking for metadata only — never `auto` —
                    keeps the fetch to the few hundred bytes a container needs.

                    No `crossorigin` attribute on purpose. The GET is cross-origin to R2, and with
                    it the element would need `Access-Control-Allow-Origin` on the bucket's response
                    before it could play a byte; without it the browser fetches the media in no-CORS
                    mode and plays it regardless. CORS on this bucket cannot be verified from the
                    application at all — `GetBucketCors` answers 403 with the current token
                    (spec §10) — so the attribute that would make playback depend on an
                    unverifiable setting is deliberately absent. */}
                <audio data-testid="player" controls preload="metadata" src={playback.url}>
                  Your browser cannot play this recording.
                </audio>
              </>
            ) : (
              // Rendered as React text, never injected HTML. `error` is one of this module's own
              // constants or a Zod message; neither is attacker-supplied today, and the day one
              // is, this is the line that keeps it inert.
              <p role="alert" data-testid="player-error" className="text-sm text-destructive">
                {playback.error}
              </p>
            )}

            {/* The way out of an expired URL, and outside the branch on purpose. A 300-second TTL
                (spec §6) is short because the URL is a bearer token, and it means an audio element
                left open eventually stops. Reloading the same path mints a fresh one through the
                same action and the same policy — no new route, no second code path to authorize,
                and the replacement is decided by RLS exactly as the first was.

                Outside the branch because the failure copy is not always final: one of the two
                messages the action can return here is "The audio store could not be reached.
                Please try again.", and spec §9 requires that an outage offer a retry rather than
                read as a refusal. The other is "This recording is not available.", where a retry
                costs one round trip and answers the same thing — that is the price of not
                branching the link on which of the two it is, which would be this page's own
                version of the leak spec §9 forbids.

                `prefetch={false}` because this route has no `loading.js` boundary for a prefetch
                to stop at, so the default would fetch the whole segment on viewport entry and sign
                a *second* URL that is then thrown away. One request, one signature. */}
            <p className="text-sm">
              <Link href={refreshHref} prefetch={false} className="underline">
                Refresh
              </Link>
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

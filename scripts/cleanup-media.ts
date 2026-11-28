/**
 * Removes what an E2E run leaves behind in R2 and in the database.
 *
 *   pnpm test:e2e:cleanup:all
 *
 * The audio suite provisions throwaway accounts, PUTs real objects into the real bucket and
 * writes `media_assets`, `media_segments`, `exercise_items` and `exercises` rows for them. Without
 * this the bucket fills with recordings no row points at and the catalog fills with fixture
 * exercises, and neither is something a test suite should leave behind in a project that also
 * holds a real teacher's work.
 *
 * **Selection is by `created_by`, never by key prefix.** Every key this application mints starts
 * with `courses/`, because it is built from a course slug and nothing else
 * (`buildMediaObjectKey`), so a prefix sweep would match the seeded teacher's real uploads too and
 * destroy them on the first run against a non-empty bucket. Keying off `created_by` is also what
 * catches the case a prefix sweep was the only way to catch: a test that uploaded an object and
 * never finalized it leaves a `pending` row, and that row still records who minted the key.
 *
 * **Run `pnpm test:e2e:cleanup:all` rather than this script directly.** `media_assets.created_by` is
 * `on delete set null`, so once the auth user is gone its rows are indistinguishable from a real
 * teacher's -- this script then leaves them alone, deliberately, and the warning it prints is what
 * that looks like. The reason this file is not the entry point is that nothing else in the
 * repository can delete an account: that lives in `scripts/cleanup-e2e-users.ts`, and running this
 * one first is the only way to reach the orphan. `scripts/cleanup-e2e-all.ts` runs both in the safe
 * order and stops if this one does not finish, which is the state that leaves rows behind, so
 * nobody has to remember the order.
 *
 * `pnpm test:e2e:cleanup:media` still runs this file on its own, and is safe to do: it deletes media
 * and never an account, so it cannot strand a recording. Use it to sweep media alone; use the
 * runner for everything.
 *
 * **A run can also modify a row it does not own.** Deleting an asset cascades to
 * `media_segments`, and `exercise_items.media_segment_id` is `on delete set null`, so any item that
 * pointed at that audio has its link cleared -- including an item belonging to a real teacher, if
 * a test ever attached a throwaway upload to seeded content. The schema enforces that, the count
 * this script prints says nothing about it, and it is the one way a run that reports success is
 * still visible from a real row.
 *
 * **`E2E_EMAIL_PREFIX` is the entire safety boundary, so it is validated before anything is
 * deleted** -- see `resolveE2eEmailPrefix`, which exists because an empty one matches every
 * account in the project.
 *
 * This script builds its own Supabase and R2 clients instead of importing
 * `getSupabaseAdminClient()` and `deleteObject` from `src/`: Node does not resolve the `@/*`
 * alias, and a loader would mean a new dependency for one operator tool. `scripts/seed.ts` takes
 * the same trade. The cost is the client construction and env validation below.
 *
 * Credentials come from the environment, never from this file. Nothing here prints one, and
 * nothing prints a whole object key: `authenticated` is deliberately not granted `object_key`, so
 * the key is treated as a secret everywhere else in this project and a failure line quotes only a
 * short prefix of one.
 */

// Node executes this script directly and requires the TypeScript extension.
// @ts-expect-error Node resolves the extension at runtime.
import { cleanupClassrooms } from "./cleanup-classrooms.ts";
import { DeleteObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

/**
 * The fewest characters a prefix may have and still be a deliberate choice.
 *
 * Four is the project's own default (`e2e-`) plus one, and the reasoning is that anything shorter
 * is not a namespace an operator picked but a namespace that got truncated on its way into the
 * environment -- `E2E_EMA`, `qa` for a longer one. Truncation is the same accident as an empty
 * value: the operator believes they have narrowed the blast radius and have not.
 */
const MIN_PREFIX_LENGTH = 4;

/**
 * The prefix used when the environment says nothing at all.
 *
 * A named constant rather than an inline literal so the "was it set?" branch below reads as the
 * decision it is: this value applies only to an absent variable, never to an invalid one.
 */
const DEFAULT_E2E_EMAIL_PREFIX = "e2e-";

/**
 * Resolves the prefix, or refuses to run.
 *
 * This guard is the whole safety argument of the script, and the dangerous case is specifically the
 * **empty** string rather than a wrong one. `"anything".startsWith("")` is `true` for every address
 * in the project, so `E2E_EMAIL_PREFIX=` -- an ordinary slip in an env file, and one that `??` does
 * not catch because it is a set-but-empty value rather than an absent one -- would select every
 * auth user, every `media_assets` row and every exercise. The objects would go from a private
 * bucket where no client can read `object_key` back, `exercises` would cascade into
 * `exercise_items`, `answer_keys` and `attempts`, not one delete would fail, and the script would
 * print a large confident count and exit 0. There is no second line of defence downstream: no
 * failure to trip the partial-cleanup check, and no rollback.
 *
 * So the empty case is caught here, before any client is constructed and before any delete is
 * issued. Do not "simplify" the reads below: `??` passes the empty string straight through (the
 * defect), and `|| "e2e-"` swallows it into the default (worse, because a typo then changes what
 * the script searches for without saying so). Only an absent variable may pick the default.
 *
 * The two shape rules are one idea. A prefix is compared with `startsWith` against a whole address,
 * so what makes it safe is ending on a separator: it forces the match to stop at a token boundary,
 * which is why `e2e-` cannot catch `e2exam@example.com` and why an operator cannot accidentally
 * reach a real account by typing `admin` without being made to finish the token. The length floor
 * is the same accident one step removed -- a truncated namespace, which the separator rule alone
 * would accept as `adm-`.
 */
function resolveE2eEmailPrefix(): string {
  // Unset and set-to-nothing are different facts, so they are read differently. `??` conflates
  // them the wrong way round: it treats an operator's deliberate `E2E_EMAIL_PREFIX=` as "no opinion"
  // and quietly falls back to the default, so a typo changes what the script searches for without
  // saying so. Only an absent variable may pick the default; a present one must be usable.
  const configured = process.env.E2E_EMAIL_PREFIX;
  const prefix = configured === undefined ? DEFAULT_E2E_EMAIL_PREFIX : configured.trim();

  if (prefix.length < MIN_PREFIX_LENGTH || !/[-_.+]$/.test(prefix)) {
    throw new Error(
      "E2E_EMAIL_PREFIX is not safe to select test accounts with. It must be at least " +
        `${MIN_PREFIX_LENGTH} characters and end with -, _, . or +, so it can only match the ` +
        "start of a throwaway address and never an existing one. Refusing to clean up: a prefix " +
        "that is empty or truncated matches every user in the project, and that would delete real " +
        "audio and real exercises. Leave it unset to use the default (e2e-).",
    );
  }

  return prefix;
}

/**
 * `auth.admin.listUsers` returns a page, and the first page is 50 rows unless asked otherwise.
 *
 * Walking every page rather than reading the first one is what keeps a long history from leaving
 * stragglers behind, and here it is load-bearing rather than tidier: the ids this lists are the
 * only way to find the rows, so a user on page two whose page was never read means audio nobody
 * can now name.
 */
const USER_PAGE_SIZE = 1000;

/**
 * How many ids go into one `in` filter.
 *
 * PostgREST carries an `in` list in the query string, and a string a few hundred uuids long is
 * where a request starts coming back as a 414 instead of a result. The project is not expected to
 * accumulate hundreds of un-cleaned test accounts -- `pnpm test:e2e:cleanup` exists for exactly
 * that -- but a cleanup tool that stops working once it has been needed most is the wrong tool.
 */
const IN_CLAUSE_SIZE = 100;

/** How much of a key a failure line may quote. See `keyFragment`. */
const KEY_FRAGMENT_LENGTH = 16;

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `${name} is not set. Copy .env.example to .env.local and fill in the value.`,
    );
  }
  return value;
}

/**
 * The error text of a thrown value, for a line that has to name what failed.
 *
 * The S3 SDK throws `Error`s, so the branch that is not an `Error` is there rather than because it
 * is expected. Credentials cannot appear in either: an AWS error's `message` is the server's
 * status line, and the config never quotes the secret it failed to use.
 */
function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * The most of a key a failure line may quote.
 *
 * Enough to tell two failures apart in a terminal; not enough to reconstruct a key, and not a whole
 * one. `keyFragment` is the only place a key reaches stdout, and it truncates rather than redacts
 * so the output still says which path the failing delete was aimed at.
 */
function keyFragment(key: string): string {
  return `${key.slice(0, KEY_FRAGMENT_LENGTH)}…`;
}

/** Splits `values` into `in`-sized groups, so no single filter outgrows the query string. */
function batches(values: string[]): string[][] {
  const out: string[][] = [];
  for (let i = 0; i < values.length; i += IN_CLAUSE_SIZE) {
    out.push(values.slice(i, i + IN_CLAUSE_SIZE));
  }
  return out;
}

/** The R2 client `src/lib/r2/client.ts` builds, inlined for the reason in the header. */
function createR2Client(): S3Client {
  return new S3Client({
    region: "auto",
    endpoint: `https://${required("R2_ACCOUNT_ID")}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: required("R2_ACCESS_KEY_ID"),
      secretAccessKey: required("R2_SECRET_ACCESS_KEY"),
    },
  });
}

/**
 * Every auth user whose address carries the prefix.
 *
 * The prefix arrives as an argument rather than being read from the environment here, so that the
 * value which decides what gets deleted is the one `resolveE2eEmailPrefix` validated on the way
 * into `main` and there is no second, unvalidated read of the same variable further down.
 */
async function listE2eUserIds(
  supabase: SupabaseClient,
  prefix: string,
): Promise<string[]> {
  const ids: string[] = [];
  let page = 1;

  for (;;) {
    const { data, error } = await supabase.auth.admin.listUsers({
      page,
      perPage: USER_PAGE_SIZE,
    });
    if (error) throw error;

    for (const user of data.users) {
      if (user.email?.startsWith(prefix)) ids.push(user.id);
    }

    if (data.users.length < USER_PAGE_SIZE) return ids;
    page += 1;
  }
}

/**
 * The `id` column of whatever the last query returned.
 *
 * One cast for every read and delete in the file, because the client is untyped: importing
 * `Database` would mean a relative `./database.types.ts` specifier, which `tsconfig.json` only
 * permits with `allowImportingTsExtensions` on, and the `@/` alias it would otherwise use is
 * exactly what Node cannot resolve (see the header). Every query below names its columns, so the
 * cast promises only what the `select` already asked for.
 */
function idsOf(data: unknown): string[] {
  return ((data ?? []) as { id: string }[]).map((row) => row.id);
}

/**
 * The object keys of the assets this batch of users created.
 *
 * `object_key` is the reason this read exists at all, and the reason it names exactly two columns:
 * the id orders the deletes and the key is what R2 is asked about.
 */
async function readE2eAssets(
  supabase: SupabaseClient,
  userIds: string[],
): Promise<{ id: string; object_key: string }[]> {
  const { data, error } = await supabase
    .from("media_assets")
    .select("id, object_key")
    .in("created_by", userIds);

  if (error) throw error;
  return (data ?? []) as { id: string; object_key: string }[];
}

/** Ids of the `table` rows whose `column` is one of `values`. */
async function readMatchingIds(
  supabase: SupabaseClient,
  table: string,
  column: string,
  values: string[],
): Promise<string[]> {
  if (values.length === 0) return [];

  const { data, error } = await supabase.from(table).select("id").in(column, values);
  if (error) throw error;
  return idsOf(data);
}

/**
 * Deletes the `table` rows whose `column` is one of `values`, and reports how many went.
 *
 * `select` after `delete` is what makes the count a fact rather than a claim: PostgREST returns the
 * deleted rows, so a filter that matched nothing reports zero instead of looking like a delete
 * that worked.
 *
 * The empty-input short circuit is not an optimization. An empty `in` list renders as `in.()`, which
 * is a filter PostgREST rejects rather than one that matches nothing -- and "no e2e user uploaded
 * anything" is the state this script has to survive, not an edge case.
 */
async function deleteMatchingIds(
  supabase: SupabaseClient,
  table: string,
  column: string,
  values: string[],
): Promise<number> {
  if (values.length === 0) return 0;

  const { data, error } = await supabase.from(table).delete().in(column, values).select("id");
  if (error) throw error;
  return idsOf(data).length;
}

/**
 * Counts creator-less assets (`created_by IS NULL`), separating rows still
 * referenced by live exercise content from unreferenced orphans.
 *
 * Neither group is deleted automatically: system-seeded recordings intentionally
 * have `created_by = NULL` when attached to exercises via `media_segments` /
 * `exercise_items` or `exercise_media_links`, while genuinely unreferenced
 * creator-less rows indicate an account deleted before its uploads were swept.
 */
export async function countCreatorlessAssets(
  supabase: SupabaseClient,
): Promise<{ unreferenced: number; referenced: number }> {
  const { data, error } = await supabase
    .from("media_assets")
    .select("id")
    .is("created_by", null);

  if (error) throw error;

  const creatorlessIds = idsOf(data);
  if (creatorlessIds.length === 0) {
    return { unreferenced: 0, referenced: 0 };
  }

  const referencedAssetIds = new Set<string>();

  for (const batch of batches(creatorlessIds)) {
    const { data: linkRows, error: linkError } = await supabase
      .from("exercise_media_links")
      .select("media_asset_id")
      .in("media_asset_id", batch);

    if (linkError) throw linkError;
    for (const row of (linkRows ?? []) as { media_asset_id: string }[]) {
      referencedAssetIds.add(row.media_asset_id);
    }

    const { data: segmentRows, error: segmentError } = await supabase
      .from("media_segments")
      .select("id, media_asset_id")
      .in("media_asset_id", batch);

    if (segmentError) throw segmentError;
    const segmentToAsset = new Map<string, string>();
    for (const row of (segmentRows ?? []) as { id: string; media_asset_id: string }[]) {
      segmentToAsset.set(row.id, row.media_asset_id);
    }

    if (segmentToAsset.size > 0) {
      for (const segmentBatch of batches([...segmentToAsset.keys()])) {
        const { data: itemRows, error: itemError } = await supabase
          .from("exercise_items")
          .select("media_segment_id")
          .in("media_segment_id", segmentBatch);

        if (itemError) throw itemError;
        for (const row of (itemRows ?? []) as { media_segment_id: string | null }[]) {
          if (!row.media_segment_id) continue;
          const assetId = segmentToAsset.get(row.media_segment_id);
          if (assetId) referencedAssetIds.add(assetId);
        }
      }
    }
  }

  return {
    unreferenced: creatorlessIds.length - referencedAssetIds.size,
    referenced: referencedAssetIds.size,
  };
}

async function main() {
  // First statement in the function, before any client exists and therefore before anything can be
  // deleted. Everything below acts on the prefix's output, so this is the one place where a value
  // that would select real content is refused.
  const prefix = resolveE2eEmailPrefix();

  const supabase = createClient(
    required("NEXT_PUBLIC_SUPABASE_URL"),
    required("SUPABASE_SERVICE_ROLE_KEY"),
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  const r2 = createR2Client();
  const bucket = required("R2_BUCKET_NAME");

  const userIds = await listE2eUserIds(supabase, prefix);
  console.log(`Looking for media created by "${prefix}*" users (${userIds.length} user(s)).`);
  await cleanupClassrooms(supabase, userIds);

  const totals = { objects: 0, mediaAssets: 0, mediaSegments: 0, exerciseItems: 0, exercises: 0 };
  let objectFailures = 0;

  for (const userBatch of batches(userIds)) {
    const assets = await readE2eAssets(supabase, userBatch);
    const exerciseIds = await readMatchingIds(supabase, "exercises", "created_by", userBatch);
    // Publication guards also protect service-role writes. Only these confirmed
    // disposable accounts' lessons may be unlocked before media cascades run.
    if (exerciseIds.length) {
      const unpublished = await supabase.from("exercises").update({ is_published: false }).in("id", exerciseIds);
      if (unpublished.error) throw unpublished.error;
    }

    // Objects before rows, and a row is deleted only once its object is gone. A failed object
    // delete therefore leaves its row behind for the next run to find -- the row still names the
    // key and the creator -- where deleting the row first would leave an object no row points at,
    // which nothing in this project can list, find or clean up later.
    //
    // DELETE is idempotent in S3, so an object a `pending` row names but a dropped upload never
    // created is answered as success, and no existence check is needed here.
    const removedAssetIds: string[] = [];

    for (const [index, asset] of assets.entries()) {
      try {
        await r2.send(new DeleteObjectCommand({ Bucket: bucket, Key: asset.object_key }));
        removedAssetIds.push(asset.id);
        totals.objects += 1;
      } catch (error) {
        objectFailures += 1;
        console.warn(
          `  object ${index + 1}/${assets.length} ${keyFragment(asset.object_key)}: ${message(error)}`,
        );
      }
    }

    // FK-safe order, read off the schema rather than guessed:
    //
    //   media_segments.media_asset_id -> media_assets ON DELETE CASCADE
    //   exercise_items.media_segment_id -> media_segments ON DELETE SET NULL
    //   exercise_items.exercise_id      -> exercises ON DELETE CASCADE
    //   answer_keys.exercise_item_id    -> exercise_items ON DELETE CASCADE
    //   attempts.exercise_id            -> exercises ON DELETE CASCADE
    //
    // So both cascades would fire on their own. The segments and items are deleted explicitly for
    // one reason: the cascade deletes them silently, and a report that cannot say how many rows it
    // removed is a report nobody can use to confirm a run cleaned up after itself.
    totals.mediaSegments += await deleteMatchingIds(
      supabase,
      "media_segments",
      "media_asset_id",
      removedAssetIds,
    );
    totals.mediaAssets += await deleteMatchingIds(supabase, "media_assets", "id", removedAssetIds);
    totals.exerciseItems += await deleteMatchingIds(
      supabase,
      "exercise_items",
      "exercise_id",
      exerciseIds,
    );
    totals.exercises += await deleteMatchingIds(supabase, "exercises", "id", exerciseIds);
  }

  console.log(
    `Removed ${totals.objects} object(s), ${totals.mediaAssets} media_assets row(s), ` +
      `${totals.mediaSegments} media_segments row(s), ${totals.exerciseItems} exercise_items row(s), ` +
      `${totals.exercises} exercise(s).`,
  );

  const { unreferenced, referenced } = await countCreatorlessAssets(supabase);
  if (referenced > 0) {
    console.log(
      `Preserved ${referenced} creator-less media_assets row(s) referenced by live exercise content.`,
    );
  }
  if (unreferenced > 0) {
    console.warn(
      `Warning: ${unreferenced} unreferenced media_assets row(s) have no creator and were left alone. ` +
        "The objects behind them are unreachable by anything in this project: there is no account " +
        "left to trace them to, and this script will not delete a row it cannot attribute. " +
        "pnpm test:e2e:cleanup:all runs media before accounts precisely so this cannot happen " +
        "going forward, so these rows predate that ordering or came from an account deleted by " +
        "hand. Each one has to be checked against real content and removed individually.",
    );
  }

  if (objectFailures > 0) {
    console.warn(
      `${objectFailures} object delete(s) failed, so their rows were kept. Re-run to retry them.`,
    );
    process.exitCode = 1;
  }
}

function isDirectExecution(): boolean {
  if (!process.argv[1]) return false;
  const entryUrl = pathToFileURL(resolve(process.argv[1])).href;
  return process.platform === "win32"
    ? entryUrl.toLowerCase() === import.meta.url.toLowerCase()
    : entryUrl === import.meta.url;
}

if (isDirectExecution()) {
  main().catch((error: unknown) => {
    console.error(message(error));
    process.exitCode = 1;
  });
}

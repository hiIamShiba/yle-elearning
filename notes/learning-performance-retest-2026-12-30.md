# Course and Listening performance retest

30 December 2026 · Node 22.23.5 · Local production builds · Configured Supabase backend

Compared the build before the loader changes with the rebuilt application. Chrome signed in as the preview student. Each run alternated three authenticated document reads of Learn and the same B1 Listening Test after course discovery. The measurements include response download and exclude browser rendering and playback. Request counts include session checks.

| Route | Before, ms | After, ms | Median before → after | Backend calls |
| --- | --- | --- | --- | --- |
| Learn | 477, 388, 384 | 426, 479, 375 | 388 → 426 ms | 10 → 8 |
| Listening Test | 1767, 1414, 1426 | 1279, 1234, 1389 | 1426 → 1279 ms | 14 → 13 |

The Listening trace showed one published exercise lookup instead of two. Key presence and media visibility checks started together. The median fell 10.3% in this small sample. Timing varies with backend load. These measurements do not establish a production speedup.

Learn omitted two completion tables and fetched only exercise IDs from completed, submitted attempts. The first 1,000 rows still require one query and longer histories still paginate. The observed median increased by 38 ms. Recheck with long histories before attributing a latency benefit. The authenticated browser test verified that two submissions for one exercise count once across the course list and course detail.

## Sign-in investigation

One local sign-in did not reach the dashboard within 45 seconds. The original probe did not retain the warning stream. A retry took 2.37 seconds. Three additional isolated sessions took 1.24, 0.75 and 0.76 seconds. The failing phase remains unknown.

The sign-in action now emits a server warning named `slow_sign_in` if the password or profile step remains pending for three seconds. Only the step and elapsed milliseconds are included. No warning covers delays before the action starts, during the redirect or while rendering the dashboard. Compare browser POST timing, warnings and dashboard requests on a future timeout. Leave the [regional rollout](tokyo-release-verification-2026-12-30.md) on hold until the classroom flow is reliable.

## Browser and function timing follow-up

Five new local sign-ins reached the dashboard in 648–1382 ms. The Washington production check timed out once in three attempts. A protected Tokyo preview running the loader updates returned four successful logins, one after 22.58 seconds. Vercel recorded four login invocations lasting 605–1527 ms. No slow password or profile warning appeared in the available logs.

Two additional Tokyo runs captured the long delay in the browser. Times below are milliseconds from the browser request start. The last column is measured from clicking Sign in.

| Browser | DNS start | DNS end | Request sent on final connection | First response byte | Dashboard |
| --- | ---: | ---: | ---: | ---: | ---: |
| Chrome | 19210 | 19251 | 19300 | 20323 | 20556 |
| Playwright Chromium | 21635 | 21635 | 21681 | 22240 | 22365 |

Most of the wait preceded the final connection. Browser timing can include an earlier connection attempt. It cannot identify the failing network component or prove whether a prior request reached the service. The near-instant DNS lookup on the second run argues against DNS resolution itself taking 21 seconds. The limited evidence does not establish a Supabase outage.

In the first default Chrome classroom run, one learner timed out despite all five login function invocations returning HTTP 200 within 1.17 seconds. A temporary HTTP/1.1 control completed the workflow including audio playback, replay, submissions and teacher results. A 31-second reading on re-login was a duplicate measurement from the first listener on that tab. The new listener measured 576 ms. A single successful control cannot establish whether protocol changes would help. No browser or protocol setting was changed for users.

The sign-in form now offers a session check after eight seconds. It sends a fresh GET to the login page with the current search parameters, allowing normal server-side session and destination checks. It never automatically retries the password. This is a recovery path while the transport issue remains open. Reproduce on another network and compare browser request events with CDN and function timing before changing infrastructure.

## Release status

The [final protected Tokyo preview](https://yle-elearning-6hljju7gn-hiiamshibas-projects.vercel.app) passed two consecutive default Chrome rehearsals (54.9 and 53.2 seconds for the test bodies). Each used a fresh teacher and four students with the original 30-second login deadline. Both exercised class creation, assignment, playback and replay, grading, history, retries, sign-out and re-login. The tests did not need the manual recovery option. The separate local regression test intercepted a pending POST and verified that recovery returns to a clean form with the original destination and only one submission.

The final local gate passed lint, typecheck, 538 unit tests, production build and 11 browser tests with 72 opt-in tests skipped. The temporary automation credential was revoked and the remaining rehearsal account count was zero. Production stayed in Washington (iad1). The preview results support readiness for another network check, but do not prove that intermittent delays have been resolved.

## Independent network check · 30 December 2026

A temporary San Francisco cloud browser reached the protected preview through sfo1 and executed the login function in hnd1. The earlier desktop runs entered through sin1. Each round used one teacher followed by four learners signing in together. The five disposable accounts had no course access. Each login used a fresh Chromium process and the original 30-second deadline.

| Round | Teacher to home (ms) | Learners to home (ms, account order) | Login response (ms, teacher first) |
| --- | ---: | --- | --- |
| 1 | 1078 | 1104, 1027, 1046, 988 | 963, 909, 905, 993, 845 |
| 2 | 637 | 962, 970, 894, 868 | 580, 835, 815, 782, 742 |

All ten reached the correct home page, retained their session after reload, passed role checks, signed out and were redirected to login on protected navigation. Median click-to-home was 979 ms, maximum 1104 ms. Browser requestStart offsets on the final connection rounded to 0–1 ms. Vercel recorded ten HTTP 200 login invocations lasting 397–1068 ms. The four learner requests arrived within 24 ms in round one and 36 ms in round two.

Several initial browser processes exited before credential submission when launched simultaneously. Staggering startup and synchronizing the clicks preserved simultaneous sign-ins. The table covers both complete rounds. The cloud test did not repeat the earlier audio and assignment rehearsals. A cloud connection differs from a home or school connection, so this result cannot rule out the previous intermittent stalls or identify the failing component.

The sandbox was removed, the temporary access credential was revoked and zero of the five accounts remained. Production was verified on iad1. This check made no production routing changes.

## Production migration · 31 December 2026 (UTC+7)

Promoted staged deployment `dpl_8H2dhXHf8aC1bYAyNw2HUXoEjspF` from commit `27287d5` to [production](https://yle-elearning.vercel.app). Vercel confirmed Node 22.x, region hnd1 and the expected Git revision. The public login page returned HTTP 200 through sin1 → hnd1 both immediately after promotion and after the live checks. The previous Washington deployment is `dpl_A1iro9m42pYLZvKLGPSgmdMba9xs`.

The local gate passed lint, typecheck, 538 unit tests, build and 11 browser tests with 72 opt-in tests skipped. The separate live Chrome classroom run passed in 39.6 seconds of test time. A disposable teacher created a group and assigned a lesson to four learners. The run verified playback, replay, URL renewal, grading, retries, saved history and teacher results. All six sign-ins including re-login reached home in 899–2492 ms. The final rehearsal account count was zero.

An existing learner reached the dashboard in 1122 ms and a teacher reached their workspace in 702 ms. Both signed out successfully. Single document completion readings were 566 ms for Dashboard, 603 ms for History, 380 ms for Learn and 1176 ms for Listening. A muted copy of the paper audio advanced 1.16 seconds. These are spot checks, not population estimates. Keep monitoring occasional connection delays independently of the region change.

# Production performance audit · 30 December 2026

On [the deployed site](https://yle-elearning.vercel.app), the median Listening click took 4.81 seconds to show the player. The page data arrived at 4.80 seconds. The browser reported playable audio at 5.41 seconds. **Investigate the server request first.**

## What the student waited for

Three clicks from the B1 Listening list to the first Listening Test in an existing preview student session. All times are milliseconds from the click. Each row is one run.

| Pending indicator | Main exercise fetch complete | Player and controls mounted | Audio canplay |
| ---: | ---: | ---: | ---: |
| 3 | 4685 | 4733 | 5407 |
| 3 | 4798 | 4805 | 5212 |
| 2 | 4924 | 4930 | 5550 |

The main fetch transferred about 8 KiB. The player followed it by 6–48 ms. Audio readiness took another 407–674 ms. The player check sampled the audio element and a main-area button on animation frames. An earlier heading probe was discarded because this workspace had no main h1. No new test was started. Canplay measures readiness, not audible playback or uninterrupted streaming.

Dashboard to History took 1149, 2347 and 1211 ms to change the heading. The link showed feedback within 1–4 ms. A full page reload follows a different path.

## Full browser navigations

Headless desktop Chrome, one network, no throttling, normal caching and prefetch. Reused sessions within each role. Times in milliseconds. LCP is the largest contentful paint observed by 450 ms after load. Streaming can show the page shell before the document completes. The main series includes the two student sweeps and one guest and teacher sweep. Separate probes used for navigation setup are excluded.

| Page | Runs | Median HTML complete | Median LCP | LCP range |
| --- | ---: | ---: | ---: | ---: |
| Signed-out home including login redirect | 3 | 624 | 648 | 620–1104 |
| Login after home | 3 | 342 | 360 | 312–484 |
| About signed out | 3 | 307 | 324 | 324–348 |
| About signed in | 3 | 1553 | 1572 | 1476–2056 |
| Student Dashboard | 6 | 3125 | 3140 | 2396–3508 |
| Learn | 6 | 1935 | 2078 | 1552–2712 |
| History | 6 | 2430 | 2482 | 1820–2952 |
| Reading paper | 3 | 4168 | 4184 | 4100–6528 |
| Listening Test | 3 | 4673 | 4836 | 4496–6852 |
| Teacher home | 3 | 1941 | 1960 | 1888–3752 |
| Teacher courses | 3 | 3131 | 3140 | 2526–3372 |
| Teacher results | 3 | 3071 | 3080 | 2516–3156 |

No browser main-thread long tasks were observed in these samples. The initial home redirect alone took 300–450 ms. An additional student login probe timed out waiting 15 s for navigation. Its retry succeeded. The cause of that timeout is unknown.

## How much remains without rendering?

Using the same student account, issue standalone authenticated document GETs in About, Dashboard, Listening order. Each response returned 200 at the expected path. These exclude browser rendering, script execution, link prefetch and separate media downloads. Times include network transport.

| Document | Production ms | Local production build ms |
| --- | --- | --- |
| About | 1014, 1592, 874 | 363, 342 |
| Dashboard | 1750, 1835, 1807 | 1036, 708 |
| Listening Test | 4810, 3054, 4265 | 1759, 2008 |

The live paper still took a median 4265 ms. The existing local build used the same backend and a loopback browser connection. Build parity, region, network, connection reuse and load were uncontrolled. The difference cannot be assigned to geography alone.

## Likely causes and next tests

1. **Long chains of backend requests.** Two isolated local Listening traces each recorded 14 successful Supabase calls in 10 dependent stages. The sequence was user → user → profile and exercise → exercise and previous attempts → parts, items and links → key presence → visible media → private media metadata → active timed attempt → attempt details. The two exercise reads are in [dispatch](../src/features/exercises/dispatch-runner.tsx) and the [structured loader](../src/features/exercises/structured/loader.ts). Reuse one authorized exercise read and test overlapping independent checks. Preserve key validation, media authorization and revision checks.
2. **Regional distance probably compounds each wait.** Production response headers consistently showed sin1 → iad1 (Singapore → Washington, D.C.). The session matched the linked Supabase project whose pooler region was ap-northeast-1 (Tokyo). Compare an identical preview near Tokyo against the current region before changing production. Confirm execution region and per-call durations in runtime traces. See [Vercel headers](https://vercel.com/docs/headers/response-headers), [region codes](https://vercel.com/docs/regions) and [Supabase regions](https://supabase.com/docs/guides/platform/regions).
3. **Shared authentication and data loading.** The local About trace showed two sequential user calls and a profile read, consistent with [proxy](../src/proxy.ts), [server identity](../src/lib/auth/get-user.ts) and [profile](../src/lib/auth/get-profile.ts). Dashboard waited for these before eight parallel reads. [Learn](../src/features/learning/loader.ts) retrieves seven datasets including full attempt history even for the course list. Test a smaller course query and review session refresh frequency while preserving server authorization and RLS.
4. **Background traffic.** Chrome started 14, 9 and 20 prefetch requests on Dashboard, Learn and the Listening list respectively in one pass through three seconds after sampling each page. Measure selective prefetch on a preview, including subsequent click speed. These counts alone do not establish a slowdown.

## Scope and verification

Production timings are synthetic samples from one location. Backend call counts come from a local Node 24 trace of the existing production build, with only endpoint categories, status and timing retained. No production function spans or SQL timings were available. No claim about a specific slow SQL query, cold starts, mobile connections, classroom concurrency or population p95 follows from these samples.

Repeat the same clicks and direct reads with the same account and paper after each change. Track the click, response completion, player and canplay separately. Record more sessions across locations before reporting percentiles. No new attempts, grading, staff edits, deployments or schema changes were requested by the probes.

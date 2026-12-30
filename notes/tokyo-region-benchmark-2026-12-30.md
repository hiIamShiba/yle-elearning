# Tokyo preview versus production · 30 December 2026

Tokyo was faster in all 20 paired page loads. I recommend Tokyo for the next controlled release. Production still serves the original Washington deployment.

## Median largest contentful paint (LCP), milliseconds

| Student page | Washington production | Tokyo preview | Time saved | Reduction |
| --- | ---: | ---: | ---: | ---: |
| Dashboard | 3008 | 712 | 2296 | 76% |
| Learn | 2356 | 756 | 1600 | 68% |
| History | 2340 | 708 | 1632 | 70% |
| Listening Test | 7368 | 1160 | 6208 | 84% |

The largest change was on the Listening paper. Its HTML finished in a median 1.01 seconds in Tokyo versus 7.19 seconds in Washington. The improvement was already present before rendering finished. This supports the [original audit](production-performance-2026-12-30.md) finding that sequential requests to the Tokyo backend are expensive over long distances. This experiment cannot assign a cost to any individual database query.

## Method

- [Production](https://yle-elearning.vercel.app) served deployment `dpl_A1iro9m42pYLZvKLGPSgmdMba9xs` in iad1. The [protected preview](https://yle-elearning-f2xrmfnob-hiiamshibas-projects.vercel.app) served `dpl_6jT8Qcrvu7XFUt2sfhpwa298EjXd` in hnd1. Both used Node 22.x and Git revision `d00d0f462e25264aade19027b46a3c1fe7e97189`. The preview was built with the uncommitted audit note present and no application diff.
- Used the linked Vercel project with a deployment-only region override and server settings. Verified both student sessions matched the linked Tokyo Supabase project. Response headers showed Singapore ingress and the intended compute region on all 40 measured navigations.
- Signed in with the same preview student in separate desktop Chrome contexts. Used full navigations with normal cache and prefetch, foregrounding each tab. Discovered the first B1 Listening Test on the preview before timing. Loaded the identical paper path in both regions. All responses returned HTTP 200 at the expected path. The player was present on all ten paper loads.
- Five rounds in Dashboard, Learn, History, Listening order. For each page, Tokyo went first in odd rounds and Washington in even rounds. Collected navigation responseEnd and the latest observed LCP 450 ms after load. Each series below is in round order. Percentage reduction uses the difference between medians divided by the production median.
- Revoked the CLI-created automation credential after testing. Confirmed anonymous preview access redirected and rechecked the production alias and region. No promotion or shared region setting change.

## Raw paired measurements in milliseconds

| Page | Region | HTML complete, rounds 1–5 | HTML median | LCP, rounds 1–5 |
| --- | --- | --- | ---: | --- |
| Dashboard | iad1 | 3360, 3006, 2815, 1873, 2991 | 2991 | 3376, 3020, 2828, 1888, 3008 |
| Dashboard | hnd1 | 422, 1095, 1106, 484, 500 | 500 | 644, 1248, 1316, 712, 704 |
| Learn | iad1 | 2336, 2374, 2481, 2332, 1576 | 2336 | 2356, 2640, 2504, 2348, 1844 |
| Learn | hnd1 | 444, 605, 825, 492, 411 | 492 | 712, 868, 1124, 756, 708 |
| History | iad1 | 3006, 2298, 2329, 2307, 2920 | 2329 | 3016, 2308, 2340, 2320, 2932 |
| History | hnd1 | 364, 415, 472, 339, 444 | 415 | 632, 708, 740, 648, 724 |
| Listening Test | iad1 | 8485, 6860, 6839, 7197, 7193 | 7193 | 8800, 7020, 7076, 7432, 7368 |
| Listening Test | hnd1 | 1149, 1204, 970, 1010, 896 | 1010 | 1416, 1368, 1128, 1160, 1060 |

## Limits and next step

One location, one student, separate builds and small samples. Preview protection, cache state, backend load and deployment-specific configuration may affect the gap. Production was slower during this test than in the original audit. One production sign-in timed out after 30 seconds and the retry took 24.5 seconds. Login and setup were excluded from the page medians. No reliable sign-in trend can be inferred.

These are page loads. Audio playback, actual interaction latency, staff workflows, submissions, mobile performance and population percentiles remain untested in this comparison. Before switching production, check media access, sign-in and teacher workflows in Tokyo. Repeat the paired routes after rollout and retain the previous deployment for rollback.

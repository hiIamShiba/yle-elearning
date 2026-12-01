# Website loading measurements

## Implementation retest

The same published B1 listening paper contained 25 assets in both runs. Three clicks per browser configuration were measured against a local production build with the configured backend. Desktop heading latency met the proposed two-second target on all three runs.

| Journey or operation | Before | After |
| --- | ---: | ---: |
| Desktop click to listening heading, median | 9,774 ms | 1,366 ms |
| Simulated mobile click to listening heading, median | 9,143 ms | 1,436 ms |
| First visible feedback on the activated listening link | None observed | 2–3 ms across six clicks |
| Learner listening media-table reads | 50 | 2 |
| Staff preview media-table reads for the same paper | 26 | 1 |
| Staff listening preview, single traced document | 4,663 ms | 1,343 ms |
| First History page, 1,001-attempt learner, median of three documents | 1,782 ms | 1,055 ms |
| Dashboard, same long-history fixture, median of three documents | 1,577 ms | 1,729 ms |

After opening Listening, starting the test and activating Play, the first actual browser `playing` event occurred at 4.02 s on desktop and 8.17 s on the simulated mobile connection (one run each). Play to playback accounted for 1.08 s and 5.10 s respectively. The mobile transfer remains a separate source of delay. Dashboard continues to aggregate the full history. The repeat did not establish an improvement there.

### Staff action traces

Each pair below uses one disposable workflow per build. For save, publish and send, the endpoint is the completed browser action response. For import it is the editor heading. The last column measures the interval after the final persistence call returns until that endpoint. It includes subsequent reads, rendering and network time. Individual invalidation and paint times cannot be separated from these traces.

| Action | Before | After | Time after persistence, before → after |
| --- | ---: | ---: | ---: |
| Save exercise item | 2,760 ms | 2,117 ms | 1,459 → 857 ms |
| Publish dictation | 3,909 ms | 3,343 ms | 1,739 → 1,168 ms |
| Send report | 2,572 ms | 1,606 ms | 1,748 → 853 ms |
| Import draft and open editor | 2,868 ms | 1,913 ms | 2,010 → 1,003 ms |

The editor now overlaps independent queries, reuses request-scoped checks, and reads the names needed for a structured exercise without loading the staff catalog. Production geographic latency, cold starts and p95 remain release measurements.

30 November 2026 · Local production build · Chrome · Configured Supabase and R2 services

## Findings and proposed work

1. **Fix media lookup on the listening critical path.** On the same published paper the learner made 50 media-table calls for 25 assets, and the staff preview made 26. The structured loader awaits each asset in order, checks visibility, and retrieves its private object key. Batch visible IDs under the learner session, batch key reads for that authorized set on the server, then sign with bounded concurrency. Preserve missing-asset behavior, short expiry and renewal. Re-run the same paper and compare it with Reading. Proposed acceptance target on this setup: at most two media database reads for 25 assets and under 2 seconds median click to heading. Measure click to first playable audio as a separate check.
2. **Give immediate feedback at the link that started the navigation.** A visible loading status appeared within 9–12 ms on Dashboard → History. On the listening link it was absent across six samples. Keep the current page usable until the next screen is ready. Mark only the active link or submit control pending, announce its state accessibly, and clear it on success, error, back or cancellation. Proposed target: feedback within 100 ms for a slow transition.
3. **Shorten slow staff mutations and exercise loads.** Time persistence separately from revalidation and editor re-rendering for publish, report submission, item save and import. Reuse the result of authorization checks within the request, narrow refresh to affected data, and parallelize independent reads. Verify the published state and report counts stay consistent after a refresh.
4. **Revisit shared loading work after the listening fix.** The History probe issued seven catalog/progress reads, a profile read and two auth requests. A new learner’s History loaded quickly. Benchmark a long-history fixture before prioritizing a focused or paginated History query. Check duplicate identity/profile reads within the server render while retaining server-side authorization and RLS.
5. **Validate at deployment.** Repeat representative routes in the deployed regions with cold and warm sessions. Capture route template, exercise type, media count, click to first feedback, click to content, action success and time to first playable audio. Report p50 and p95 with sample counts. Avoid recording responses, personal identifiers or signed URLs.

## Method and limits

Used the existing Next.js production build and a real Chrome browser with public, learner, teacher and admin sessions. The browser-to-web-server hop was local. Some benchmark processes overlapped, so treat the figures as a baseline. Repeated document navigations used a warm server and a reused browser context. Unless explicitly labelled, timings are desktop and unthrottled. Staff role comparisons may use different exercises. Learner timings used the first published exercise by slug of each type in B1 Preliminary, with a newly enrolled disposable student. Write timings used isolated disposable fixtures. No deployment, application code, or schema change was made.

All durations below are milliseconds. Browser Navigation Timing measures first byte and document response end from navigation start. The load event can wait for additional resources. Click timings are listed separately with their endpoints. Three repeats support medians and ranges, not production percentiles. Media upload initially failed on the alternate local origin; successful upload and playback figures use localhost:3000. Fixture cleanup ran after both media runs.

## Click to visible feedback and destination heading

| Journey | Runs | First visible loading status | Heading median | Heading range |
|---|---|---|---|---|
| Dashboard to History | 3 | 9–12 | 370 | 359–386 |
| Learn to course | 3 | None observed | 387 | 365–389 |
| Desktop open listening | 3 | None observed | 9774 | 9238–10647 |
| Mobile simulation open listening | 3 | None observed | 9143 | 9065–10020 |

Measured on animation frames after the actual click. The probe looked for a visible role=status element containing “Loading” and the changed main heading. It does not measure all visual changes or the first decoded audio frame. Mobile simulation used a 390-pixel viewport, 120 ms configured network latency, 200 kB/s down and 90 kB/s up, with no CPU throttling.

## Page loads

| Role | Page / exercise | Runs | First byte median | Document end median | Document end range | Load event median |
|---|---|---|---|---|---|---|
| guest | / | 3 | 117 | 118 | 15–268 | 181 |
| guest | /login | 3 | 8 | 9 | 8–20 | 20 |
| guest | /signup | 3 | 2 | 3 | 2–9 | 12 |
| guest | /about | 3 | 2 | 3 | 2–3 | 15 |
| guest | /forbidden | 3 | 5 | 5 | 4–7 | 22 |
| teacher | /teacher | 3 | 378 | 797 | 757–912 | 799 |
| teacher | /teacher/courses | 3 | 333 | 698 | 680–726 | 698 |
| teacher | /teacher/groups | 3 | 336 | 620 | 607–626 | 621 |
| teacher | /teacher/results | 3 | 340 | 672 | 655–861 | 677 |
| teacher | /teacher/audio | 3 | 334 | 781 | 778–890 | 782 |
| teacher | /teacher/import | 3 | 329 | 331 | 312–331 | 351 |
| teacher | /teacher/exercises/new | 3 | 342 | 698 | 690–749 | 699 |
| teacher | /teacher/reports | 3 | 346 | 660 | 598–858 | 661 |
| teacher | /teacher/exercises/[id] | 3 | 340 | 1475 | 1309–1666 | 1476 |
| teacher | /teacher/groups/[id] | 3 | 328 | 575 | 561–596 | 576 |
| teacher | /teacher/results/[id] | 3 | 326 | 473 | 449–692 | 474 |
| teacher | /teacher/reports/[id] | 3 | 334 | 720 | 660–742 | 721 |
| teacher | /teacher/exercises/[id]/preview | 3 | 342 | 4934 | 4886–4994 | 5541 |
| teacher | /teacher/assignments/[id] | 3 | 337 | 685 | 662–740 | 686 |
| admin | /admin | 3 | 597 | 607 | 602–619 | 613 |
| admin | /admin/courses | 3 | 586 | 587 | 570–595 | 604 |
| admin | /admin/reports | 3 | 679 | 681 | 623–682 | 694 |
| admin | /teacher | 3 | 332 | 685 | 672–694 | 687 |
| admin | /admin/courses/[id] | 3 | 548 | 550 | 549–563 | 580 |
| admin | /teacher/reports/[id] | 3 | 330 | 665 | 617–726 | 667 |
| admin | /teacher/exercises/[id] | 3 | 328 | 1694 | 1656–1733 | 1696 |
| admin | /teacher/exercises/[id]/preview | 3 | 336 | 991 | 959–994 | 994 |
| student | dashboard | 3 | 340 | 502 | 494–549 | 502 |
| student | learn | 3 | 344 | 367 | 364–393 | 368 |
| student | course | 3 | 325 | 369 | 369–442 | 370 |
| student | skill READING | 3 | 375 | 383 | 383–389 | 391 |
| student | skill LISTENING | 3 | 331 | 370 | 369–406 | 371 |
| student | skill VOCABULARY | 3 | 331 | 380 | 357–481 | 381 |
| student | skill GRAMMAR | 3 | 310 | 357 | 355–363 | 358 |
| student | history | 3 | 346 | 385 | 356–399 | 386 |
| student | dictation | 3 | 324 | 1554 | 1407–1627 | 1972 |
| student | listening_test | 3 | 328 | 9108 | 8754–9199 | 9111 |
| student | reading_test | 3 | 354 | 1249 | 1099–1296 | 1250 |
| student | grammar_bank | 3 | 324 | 1226 | 1194–1271 | 1231 |
| student | grammar_lesson | 3 | 323 | 1006 | 998–1053 | 1030 |
| student | vocab_deck | 3 | 318 | 771 | 734–924 | 773 |

The guest home route includes its redirect to login. For the remaining dynamic detail pages, the fixture browser recorded the network requests below. Fetch timings for client navigation start when Chrome dispatches the request.

| Additional detail route | Request type | Runs | Response median | Range |
|---|---|---|---|---|
| /history/[id] | document | 4 | 656 | 395–675 |
| /history/[id] | fetch | 4 | 676 | 643–735 |
| /assignments/[id] | fetch | 1 | 1255 | 1255 |
| /media/play/[id] | document | 1 | 584 | 584 |

## Server dependency trace

| Session | Page | HTTP duration | Supabase calls | Media-table calls | Cumulative media request time |
|---|---|---|---|---|---|
| student | history | 704 | 10 | 0 | 0 |
| student | reading_test | 1172 | 11 | 0 | 0 |
| student | dictation | 1826 | 12 | 3 | 442 |
| student | listening_test | 8667 | 61 | 50 | 7544 |
| admin | listening_test | 4663 | 37 | 26 | 3521 |
| admin | reading_test | 1043 | 11 | 0 | 0 |

The dedicated server counted completed outgoing Supabase HTTP requests while serving one authenticated document at a time, without browser prefetching. Cumulative durations can overlap. Source inspection confirmed sequential per-asset awaits in the two media-heavy loaders. R2 signing, transfer and decode are separate phases.

## Sign-in and staff navigation

| Role | Journey | Runs | Observed times |
|---|---|---|---|
| guest | /about click /login | 3 | 27, 41, 23 |
| teacher | sign in to heading | 1 | 3664 |
| teacher | /teacher click /teacher/reports | 3 | 652, 671, 672 |
| admin | sign in to heading | 1 | 986 |
| admin | /admin click /admin/courses | 3 | 690, 705, 704 |
| student | student sign-in | 1 | 1186 |

## User actions

Playwright timings below run from the start of a click through the next successful assertion in that test. They include automation polling and are upper estimates for the asserted UI state. See the cited test line and following assertion for its exact meaning. For the supplementary disposable course, the endpoint was the success message, updated roster count, destination heading or sign-in control.

| Action / control | Test file and line | Runs | Median | Range |
|---|---|---|---|---|
| Sign in | b1-rollout.spec.ts:390 | 1 | 1458 | 1458 |
| Open course | b1-rollout.spec.ts:399 | 1 | 1083 | 1083 |
| Submit checkpoint | b1-rollout.spec.ts:433 | 1 | 2711 | 2711 |
| Open full Exercise bank | b1-rollout.spec.ts:436 | 1 | 1880 | 1880 |
| View saved result | b1-rollout.spec.ts:445 | 1 | 1892 | 1892 |
| Submit test | b1-rollout.spec.ts:463 | 1 | 1876 | 1876 |
| Sign in | b1-rollout.spec.ts:480 | 1 | 851 | 851 |
| Sign in | classroom.spec.ts:13 | 3 | 839 | 827–841 |
| Create group | classroom.spec.ts:90 | 1 | 1400 | 1400 |
| Add student | classroom.spec.ts:95 | 4 | 1353 | 1349–1363 |
| Assign exercise | classroom.spec.ts:99 | 1 | 1355 | 1355 |
| Start assignment | classroom.spec.ts:109 | 4 | 16 | 11–19 |
| Stop | classroom.spec.ts:127 | 1 | 12 | 12 |
| Submit answers | classroom.spec.ts:21 | 8 | 1355 | 847–1367 |
| Practice again | classroom.spec.ts:156 | 2 | 254 | 247–261 |
| Sign in | content.spec.ts:28 | 1 | 842 | 842 |
| Create draft | content.spec.ts:30 | 1 | 2395 | 2395 |
| Add item | content.spec.ts:32 | 1 | 2909 | 2909 |
| Validate & publish | content.spec.ts:33 | 1 | 1876 | 1876 |
| attach-submit | content.spec.ts:46 | 1 | 1350 | 1350 |
| Validate & publish | content.spec.ts:47 | 1 | 3945 | 3945 |
| Sign in | content.spec.ts:50 | 2 | 591 | 335–847 |
| Sign in | dictation.spec.ts:137 | 1 | 851 | 851 |
| Submit answers | dictation.spec.ts:164 | 1 | 1360 | 1360 |
| Sign in | dictation.spec.ts:25 | 1 | 848 | 848 |
| Sign in | grammar.spec.ts:128 | 1 | 849 | 849 |
| Save section | grammar.spec.ts:142 | 1 | 20 | 20 |
| Save section | grammar.spec.ts:149 | 1 | 844 | 844 |
| Section III: Combine Sentences — Easy | grammar.spec.ts:154 | 1 | 14 | 14 |
| Save section | grammar.spec.ts:156 | 1 | 819 | 819 |
| Mark theory read | grammar.spec.ts:162 | 1 | 884 | 884 |
| Submit checkpoint | grammar.spec.ts:171 | 1 | 2195 | 2195 |
| Open full Exercise bank | grammar.spec.ts:174 | 1 | 1858 | 1858 |
| Sign in | learning.spec.ts:15 | 2 | 842 | 841–842 |
| E2E listening skill | learning.spec.ts:88 | 1 | 1158 | 1158 |
| Navigation menu | learning.spec.ts:118 | 2 | 18 | 16–19 |
| Attempt history | learning.spec.ts:149 | 1 | 25 | 25 |
| Sign in | listening.spec.ts:257 | 1 | 845 | 845 |
| Start test | listening.spec.ts:265 | 1 | 840 | 840 |
| Control at test line | listening.spec.ts:284 | 1 | 16 | 16 |
| Control at test line | listening.spec.ts:286 | 1 | 18 | 18 |
| Control at test line | listening.spec.ts:288 | 1 | 16 | 16 |
| Part 3: Questions 14–19 | listening.spec.ts:294 | 1 | 1907 | 1907 |
| Submit test | listening.spec.ts:302 | 1 | 1866 | 1866 |
| View saved result | listening.spec.ts:306 | 1 | 24 | 24 |
| Sign in | media.spec.ts:199 | 3 | 853 | 852–1425 |
| Sign in | multi-exercise.spec.ts:111 | 1 | 1527 | 1527 |
| Start practice | multi-exercise.spec.ts:117 | 1 | 1354 | 1354 |
| Submit test | multi-exercise.spec.ts:126 | 1 | 2385 | 2385 |
| View saved result | multi-exercise.spec.ts:129 | 1 | 340 | 340 |
| Sign in | reading.spec.ts:110 | 1 | 863 | 863 |
| Start test | reading.spec.ts:118 | 1 | 856 | 856 |
| Submit test | reading.spec.ts:148 | 1 | 1907 | 1907 |
| View saved result | reading.spec.ts:152 | 1 | 37 | 37 |
| Sign in | role-workspaces.spec.ts:21 | 5 | 881 | 850–1369 |
| Open roster | role-workspaces.spec.ts:148 | 1 | 941 | 941 |
| Assign teacher | role-workspaces.spec.ts:153 | 1 | 1375 | 1375 |
| Enroll student | role-workspaces.spec.ts:158 | 1 | 1377 | 1377 |
| Provision & enroll student | role-workspaces.spec.ts:167 | 1 | 1902 | 1902 |
| Send report to teacher | role-workspaces.spec.ts:173 | 1 | 2920 | 2920 |
| Open staff preview | role-workspaces.spec.ts:177 | 1 | 1384 | 1384 |
| Show grading key | role-workspaces.spec.ts:181 | 1 | 30 | 30 |
| Open | role-workspaces.spec.ts:200 | 1 | 865 | 865 |
| Acknowledge report | role-workspaces.spec.ts:202 | 1 | 1383 | 1383 |
| Mark resolved | role-workspaces.spec.ts:205 | 1 | 1361 | 1361 |
| Create group | role-workspaces.spec.ts:212 | 1 | 1933 | 1933 |
| Add student | role-workspaces.spec.ts:217 | 1 | 1381 | 1381 |
| Assign exercise | role-workspaces.spec.ts:221 | 1 | 1364 | 1364 |
| Start assignment | role-workspaces.spec.ts:237 | 1 | 252 | 252 |
| Start test | role-workspaces.spec.ts:241 | 1 | 1365 | 1365 |
| Submit test | role-workspaces.spec.ts:244 | 1 | 1884 | 1884 |
| View saved result | role-workspaces.spec.ts:248 | 1 | 232 | 232 |
| Inspect | role-workspaces.spec.ts:262 | 1 | 852 | 852 |
| Sign in | timed-test.spec.ts:228 | 1 | 867 | 867 |
| Start test | timed-test.spec.ts:238 | 1 | 22 | 22 |
| Start test | timed-test.spec.ts:242 | 1 | 851 | 851 |
| Submit test | timed-test.spec.ts:258 | 1 | 1903 | 1903 |
| Start test | timed-test.spec.ts:267 | 1 | 26 | 26 |
| Control at test line | timed-test.spec.ts:275 | 1 | 46 | 46 |
| Control at test line | timed-test.spec.ts:277 | 1 | 30 | 30 |
| Control at test line | timed-test.spec.ts:280 | 1 | 22 | 22 |
| Part 3: Gap fill | timed-test.spec.ts:284 | 1 | 33 | 33 |
| Submit test | timed-test.spec.ts:288 | 1 | 2401 | 2401 |
| Sign in | vocab.spec.ts:154 | 1 | 856 | 856 |
| Open Type the word | vocab.spec.ts:190 | 1 | 1892 | 1892 |
| Finish round | vocab.spec.ts:194 | 1 | 1356 | 1356 |
| View saved result | vocab.spec.ts:197 | 1 | 215 | 215 |
| audio-submit | media.spec.ts:309 | 2 | 3164 | 2889–3438 |
| attach-submit | media.spec.ts:331 | 2 | 1643 | 1396–1890 |
| Save course | Supplementary browser run | 1 | 1346 | 1346 |
| Remove from disposable course: Assigned teachers | Supplementary browser run | 1 | 1406 | 1406 |
| Remove from disposable course: Enrolled students | Supplementary browser run | 1 | 1352 | 1352 |
| Import draft to editor | Supplementary browser run | 1 | 2907 | 2907 |
| Sign out | Supplementary browser run | 1 | 328 | 328 |

## Network timings during end-to-end workflows

These durations cover individual completed browser requests, including background saves. The same POST route can serve several actions. Samples grouped by exercise suite can contain different fixture sizes. External transfers may include test-controlled assets in runner suites. The media upload suite performed real R2 PUTs.

| Suite | Path | Kind | Runs | Median | Range |
|---|---|---|---|---|---|
| b1-rollout.spec.ts | /login | POST action | 2 | 1132 | 951–1312 |
| b1-rollout.spec.ts | /learn/exercises/[id] | POST action | 5 | 1204 | 625–2290 |
| b1-rollout.spec.ts | [external media] | GET image | 21 | 19 | 7–20 |
| b1-rollout.spec.ts | [external media] | GET media | 2 | 11 | 2–19 |
| content.spec.ts | /login | POST action | 2 | 916 | 844–987 |
| content.spec.ts | /teacher/exercises/new | POST action | 1 | 2011 | 2011 |
| content.spec.ts | /teacher/exercises/[id] | POST action | 4 | 2131 | 210–3871 |
| content.spec.ts | /teacher/audio | POST action | 1 | 1231 | 1231 |
| dictation.spec.ts | /login | POST action | 2 | 919 | 836–1001 |
| dictation.spec.ts | [external media] | GET media | 1 | 253 | 253 |
| dictation.spec.ts | /learn/exercises/[id] | POST action | 1 | 1172 | 1172 |
| grammar.spec.ts | /login | POST action | 1 | 877 | 877 |
| grammar.spec.ts | /learn/exercises/[id] | POST action | 3 | 1535 | 1214–1880 |
| learning.spec.ts | /login | POST action | 2 | 854 | 823–884 |
| listening.spec.ts | /login | POST action | 1 | 949 | 949 |
| listening.spec.ts | /learn/exercises/[id] | POST action | 3 | 520 | 353–763 |
| listening.spec.ts | [external media] | GET image | 21 | 10 | 3–10 |
| listening.spec.ts | [external media] | GET media | 3 | 3 | 2–5 |
| media.spec.ts | /login | POST action | 3 | 1010 | 924–1387 |
| media.spec.ts | /teacher/audio | POST action | 7 | 1208 | 902–1369 |
| multi-exercise.spec.ts | /login | POST action | 1 | 1345 | 1345 |
| multi-exercise.spec.ts | /learn/exercises/[id] | POST action | 4 | 558 | 412–2598 |
| reading.spec.ts | /login | POST action | 1 | 942 | 942 |
| reading.spec.ts | /learn/exercises/[id] | POST action | 5 | 374 | 345–2441 |
| role-workspaces.spec.ts | /login | POST action | 5 | 1117 | 1081–1164 |
| role-workspaces.spec.ts | /admin/courses/[id] | POST action | 3 | 1133 | 1077–1738 |
| role-workspaces.spec.ts | /teacher/exercises/[id] | POST action | 1 | 2582 | 2582 |
| role-workspaces.spec.ts | /teacher/reports/[id] | POST action | 2 | 1123 | 1025–1220 |
| role-workspaces.spec.ts | /teacher/groups | POST action | 1 | 1779 | 1779 |
| role-workspaces.spec.ts | /teacher/groups/[id] | POST action | 2 | 1071 | 935–1206 |
| role-workspaces.spec.ts | /assignments/[id] | POST action | 1 | 729 | 729 |
| timed-test.spec.ts | /login | POST action | 1 | 990 | 990 |
| timed-test.spec.ts | /learn/exercises/[id] | POST action | 6 | 356 | 331–652 |
| timed-test.spec.ts | [external media] | GET media | 2 | 5 | 5–5 |
| vocab.spec.ts | /login | POST action | 1 | 844 | 844 |
| vocab.spec.ts | /learn/exercises/[id] | POST action | 3 | 925 | 859–1528 |
| media.spec.ts | [external media] | PUT fetch | 2 | 546 | 386–706 |

## Coverage boundaries

The baseline covers all page route templates, the six published exercise types and successful core workflows for the three roles. It does not exhaust every dataset, game state, browser, cache state, retry, or operational failure. Conditional enrollment recovery, transient service failures and cold deployment starts have no successful-path timing here. Image upload helpers have no standalone browser upload control in the inspected source. Real classroom concurrency, production geographic latency, and per-action p95 remain unmeasured. A first heading, completed server response, and playable media are distinct endpoints.

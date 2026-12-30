# Tokyo release verification · 30 December 2026

**Rolled back.** Production was restored to `dpl_A1iro9m42pYLZvKLGPSgmdMba9xs` (iad1). The live login returned HTTP 200 through sin1 and iad1 after rollback. The regional override from commit `c98094c` was removed to keep future deployments consistent with that decision.

The [latency benchmark](tokyo-region-benchmark-2026-12-30.md) measured faster authenticated page loads. It excluded sign-in. The release required reliable authentication and complete classroom workflows as well.

## Before promotion

- The protected Tokyo preview passed a disposable teacher and four-student rehearsal in Chrome. The teacher created a group, enrolled the learners, assigned the owned dictation and checked pending and completed results. Learners played, stopped and replayed audio, submitted answers, retried and checked history. The test covered signed URL renewal, a mobile viewport and sign-in after logout.
- Used a temporary copy of the repository classroom test with unique fixture credentials, scoped preview cookies and playback assertions requiring an advancing audio clock. Kept fixture-specific cleanup and disabled unrelated global cleanup and screenshots.
- On the preview, existing student and teacher logins initially took 20.1 and 21.2 seconds. Repeats took 0.88 and 0.57 seconds. The staged production build passed both sign-ins in 1.67 and 0.90 seconds. Both builds passed session reload, student denial on the teacher route, sign-out and subsequent denial, teacher page loads and muted playback from the Listening paper source without starting a new attempt.
- Node 22.23.5 and pnpm 12.6.0 passed lint, typecheck, 534 unit tests, build and the local Playwright gate (10 passed, 72 skipped). Vercel reported Node 22.x and hnd1 for staged deployment `dpl_GeAErkHKdxvWej7UZ4uAZHHuH6Zp`.

## Live results and decision

After promotion, the production alias resolved to that exact build. Student and teacher sign-in took 0.93 and 0.75 seconds in the first smoke run. Playback advanced 1.18 seconds and the role and sign-out checks passed. A repeat student sign-in took 20.7 seconds.

The first live classroom rehearsal created the group and memberships and signed in all five accounts, but timed out waiting for a Start assignment link. Two fresh rehearsals timed out waiting for teacher sign-in after 30 and 65 seconds. With student sign-ins staggered by 1.8 seconds, three students opened the assignment and one failed to reach the dashboard within 65 seconds.

The previous Washington deployment was restored. The same staggered control there also timed out after 65 seconds at teacher sign-in. The failures remain unexplained. This evidence does not establish a Tokyo regression or show that rollback fixed authentication. The temporary automation credential was revoked and a final check found zero remaining release rehearsal accounts.

Before retrying the switch, correlate login POSTs with Vercel request durations and Supabase Auth events, then repeat the classroom rehearsal on both deployments. Keep user identifiers, credentials, cookies, signed URLs and answers out of logs.

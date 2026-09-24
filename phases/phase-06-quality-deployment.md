# Phase 06 — Production Quality and Deployment

## Objective

Deploy the small-scale production version for fewer than 10 students using managed infrastructure with initial target cost near $0/month.

## Deployment architecture

```text
GitHub
   ↓
Vercel Hobby
   ↓
Next.js
   ├── Supabase Free
   └── Cloudflare R2
```

## Scope

Implement:

- Vercel project configuration;
- production environment variables;
- Supabase production project;
- R2 production bucket;
- R2 CORS policy;
- domain configuration when available;
- CI checks;
- Playwright smoke test against a deploy preview where practical;
- error handling;
- logging without secrets;
- basic rate limiting strategy for expensive mutations where needed.

## Production checklist

### Vercel
- production env vars set;
- preview env vars separated where practical;
- build succeeds;
- server-only modules are not bundled into client components.

### Supabase
- migrations applied;
- RLS enabled;
- production auth settings verified;
- email redirect URLs configured;
- backups/retention understood for the selected plan.

### R2
- bucket private;
- CORS only allows intended web origins;
- presigned URL expiries short;
- upload MIME/size controls active;
- lifecycle policy considered for abandoned temp uploads if needed.

## Observability

Minimum:

- Vercel logs for server errors;
- application error boundaries;
- structured error messages to the UI;
- no secret values in logs.

## Load test baseline

Before inviting students, simulate at least:

- 10 active users;
- repeated audio playback;
- repeated attempt submissions.

Monitor:

- Vercel function duration;
- database latency;
- R2 object access;
- error rates;
- bandwidth/egress quotas.

## Acceptance criteria

- production URL works;
- login works;
- Dictation works end-to-end;
- teacher can publish content;
- student isolation passes a manual/security test;
- deployment rollback path is known;
- monitoring can identify failed submissions;
- no secrets appear in repository/build logs.

## Cost rule

Do not upgrade to paid plans merely because the application is public. Upgrade when a concrete quota, reliability, commercial-use requirement, or operational need is reached.

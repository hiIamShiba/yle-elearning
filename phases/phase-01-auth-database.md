# Phase 01 — Authentication and Database

## Objective

Establish identity, roles, core relational schema, RLS, and server/client Supabase access patterns.

## Scope

Implement:

- sign up/sign in/sign out;
- authenticated session handling;
- profile creation/loading;
- roles: student, teacher, admin;
- core tables from `docs/data-model.md`;
- migrations and seed data;
- RLS policies;
- protected route examples;
- server authorization helper.

## Database deliverables

Create migrations for:

- profiles;
- courses;
- skills;
- course_skills;
- exercises;
- exercise_items;
- answer_keys;
- media_assets;
- media_segments;
- enrollments;
- attempts;
- attempt_answers.

## RLS minimum

Verify that:

- anonymous users cannot access unpublished protected content;
- students cannot read answer_keys;
- students can read/write only their own attempt records;
- teachers/admins can perform the intended content operations;
- one student cannot read another student's attempts.

## Acceptance tests

Write integration tests for authorization-critical queries/policies where practical.

Write E2E tests for:

1. user signs in;
2. protected page is accessible;
3. unauthenticated access is redirected/blocked;
4. student cannot access teacher-only route.

## Acceptance criteria

- auth persists across refresh;
- server can resolve current user securely;
- profile role is available;
- all core tables exist through migrations;
- RLS is enabled on protected tables;
- student cannot retrieve answer keys;
- all existing tests pass.

## Non-goals

- no R2 upload yet;
- no Dictation UI;
- no progress dashboard.

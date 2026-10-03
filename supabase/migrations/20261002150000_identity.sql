-- Phase 01 — identity
--
-- profiles, plus the two triggers that keep it correct.
--
-- RLS is enabled and privileges are granted explicitly here rather than relying on
-- the Supabase project settings "automatically expose new tables" or "automatic RLS".
-- See AGENTS.md section 6.

-- ---------------------------------------------------------------------------
-- updated_at maintenance
-- ---------------------------------------------------------------------------
-- SECURITY INVOKER on purpose: this needs no elevated privileges, so making it
-- SECURITY DEFINER would add an attack surface for nothing.

create function public.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- profile creation on signup
-- ---------------------------------------------------------------------------
-- Fires for every auth user regardless of which path created them (app, Supabase
-- dashboard, SQL, a future admin tool). A server-side upsert would fail open and
-- leave an auth user with no profile.

create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, role, created_at, updated_at)
  values (new.id, 'student', now(), now())
  on conflict (id) do nothing;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role text not null default 'student'
    check (role in ('student', 'teacher', 'admin')),
  display_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.profiles is
  'One row per auth user. role is text + CHECK rather than an enum so adding a role is not a migration.';

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;

-- Own row only. Deliberately no policy that inspects `role`: a policy reading the
-- table it governs recurses infinitely. Teacher/admin reads of other profiles are
-- deferred to Phase 04. See specs/auth-and-data-model.md section 3.1.
create policy profiles_select_own
  on public.profiles
  for select
  to authenticated
  using (id = auth.uid());

-- Row scope. Column scope is enforced by the grants below, because RLS restricts
-- rows and never columns.
create policy profiles_update_own
  on public.profiles
  for update
  to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------
-- Three layers stop a student from making themselves admin:
--   1. no INSERT policy   -> cannot create a profile row at any role
--   2. no INSERT privilege -> the trigger inserts as SECURITY DEFINER, so
--                             authenticated never needs it
--   3. column grant below  -> UPDATE cannot touch `role` at all

revoke all on table public.profiles from anon, authenticated;

grant select on table public.profiles to authenticated;
grant update (display_name) on table public.profiles to authenticated;

grant all on table public.profiles to service_role;

-- The trigger fires as supabase_auth_admin, so it needs EXECUTE explicitly once
-- the PUBLIC grant is gone. Without this revoke, public.handle_new_user() would be
-- reachable by anon at /rest/v1/rpc/handle_new_user, letting anyone insert a
-- profile with any role -- the exact lint the Supabase advisor reports.
revoke execute on function public.handle_new_user() from public;
grant  execute on function public.handle_new_user() to supabase_auth_admin;

revoke execute on function public.set_updated_at() from public;

-- Phase 01 — close the leftover auto-RLS helper
--
-- The hosted project was created with "Enable automatic RLS" turned on, which installs
-- public.rls_auto_enable() as a SECURITY DEFINER function in the exposed public schema.
-- Turning that setting off does not remove the function, so it stayed callable by anon
-- and authenticated at /rest/v1/rpc/rls_auto_enable -- the sole cause of the two
-- `*_security_definer_function_executable` Supabase advisor warnings.
--
-- It is revoked rather than dropped: Supabase owns this function and re-creates it if
-- the automatic-RLS setting is ever restored. Revoking EXECUTE clears the warnings
-- without breaking that.
--
-- Guarded because the function only exists where automatic RLS was ever enabled. A
-- local stack started from this repository never has it, and REVOKE has no IF EXISTS
-- form, so an unguarded statement would fail there.

do $$
begin
  if exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'rls_auto_enable'
  ) then
    execute 'revoke execute on function public.rls_auto_enable() from public';
  end if;
end;
$$;

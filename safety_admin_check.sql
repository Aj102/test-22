-- =========================================================
-- Safety filter admin review: diagnostics (READ-ONLY)
-- Use this when the Admin Dashboard shows:
--   Could not find the function public.admin_safety_works
--   without parameters in the schema cache
--
-- Root causes, in order of likelihood:
--   1. safety_admin.sql was never run (or only part of it was run).
--   2. safety_admin.sql hit an error and the whole transaction rolled back,
--      so no function exists. Re-run it and read the error at the bottom.
--   3. The functions exist but PostgREST's schema cache is stale.
--      Fix: notify pgrst, 'reload schema';  (or Supabase Dashboard ->
--      Project Settings -> API -> Reload schema).
--
-- This script changes nothing. Every row should read is_ok = true.
-- =========================================================

select
    'public.projects table exists' as check_name,
    exists (
        select 1 from information_schema.tables
        where table_schema = 'public' and table_name = 'projects'
    ) as is_ok,
    'The safety columns are added here' as hint
union all
select
    'public.featured table exists',
    exists (
        select 1 from information_schema.tables
        where table_schema = 'public' and table_name = 'featured'
    ),
    'If this is false, the ALTER in safety_admin.sql fails and everything rolls back'
union all
select
    'projects.safety_override column',
    exists (
        select 1 from information_schema.columns
        where table_schema = 'public'
          and table_name = 'projects'
          and column_name = 'safety_override'
    ) as is_ok,
    'Run safety_admin.sql if false' as hint
union all
select
    'featured.safety_override column',
    exists (
        select 1 from information_schema.columns
        where table_schema = 'public'
          and table_name = 'featured'
          and column_name = 'safety_override'
    ),
    'Run safety_admin.sql if false'
union all
select
    'admin_safety_works() exists with 0 arguments',
    exists (
        select 1 from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public'
          and p.proname = 'admin_safety_works'
          and p.pronargs = 0
    ),
    'The dashboard calls this RPC with no arguments'
union all
select
    'admin_set_safety_override(text, text, uuid, integer, boolean) exists',
    exists (
        select 1 from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public'
          and p.proname = 'admin_set_safety_override'
          and p.pronargs = 5
    ),
    'Used by the Restore button'
union all
select
    'admin_delete_safety_work(text, text, uuid, integer) exists',
    exists (
        select 1 from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public'
          and p.proname = 'admin_delete_safety_work'
          and p.pronargs = 4
    ),
    'Used by the Delete button'
union all
select
    'authenticated role may execute admin_safety_works',
    exists (
        select 1 from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public'
          and p.proname = 'admin_safety_works'
          and p.pronargs = 0
          and has_function_privilege('authenticated', p.oid, 'execute')
    ),
    'Without this grant PostgREST hides the function from signed-in admins'
union all
select
    'storage policy uploads_admin_delete exists',
    exists (
        select 1 from pg_policies
        where schemaname = 'storage'
          and tablename = 'objects'
          and policyname = 'uploads_admin_delete'
    ),
    'Only needed so Delete can also remove the stored file'
union all
select
    'public.is_admin() exists',
    exists (
        select 1 from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public'
          and p.proname = 'is_admin'
    ),
    'Run teacher_invites.sql before safety_admin.sql if false';

-- After any fix above, refresh the API schema cache:
-- notify pgrst, 'reload schema';

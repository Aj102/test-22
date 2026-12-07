-- =========================================================
-- Safety filter admin review v1 (2026-12-05)
-- Run AFTER teacher_invites.sql (needs public.is_admin()).
-- Safe to run more than once.
--
-- 1) Adds projects.safety_override / featured.safety_override: when true,
--    the page-level safety filter stops hiding that work.
-- 2) Admin RPCs to list works, restore them, or delete them.
-- 3) Lets admins remove the stored file of a deleted project.
-- =========================================================

begin;

-- 1) Override flags -------------------------------------------------------
alter table public.projects
    add column if not exists safety_override boolean not null default false;

alter table public.featured
    add column if not exists safety_override boolean not null default false;

-- 2) Admin: list every work so the dashboard can show what is hidden ------
create or replace function public.admin_safety_works()
returns table (
    kind text,
    work_id text,
    user_id uuid,
    slot integer,
    author text,
    title text,
    description text,
    group_title text,
    file_name text,
    category text,
    file_url text,
    storage_path text,
    is_public boolean,
    safety_override boolean,
    created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
    if auth.uid() is null or not public.is_admin() then
        raise exception using errcode = '42501', message = 'Admin access required.';
    end if;

    return query
        select works.*
        from (
            select 'project'::text as kind,
                   p.id::text as work_id,
                   p.user_id,
                   null::integer as slot,
                   coalesce(nullif(btrim(concat_ws(' ', pr.fname, pr.lname)), ''), 'CFSI Student') as author,
                   p.title,
                   coalesce(p.description, '') as description,
                   p.group_title,
                   p.file_name,
                   p.category,
                   p.file_url,
                   p.storage_path,
                   p.is_public,
                   p.safety_override,
                   p.created_at
            from public.projects p
            left join public.profiles pr on pr.id = p.user_id
            union all
            select 'featured'::text as kind,
                   (f.user_id::text || ':' || f.slot::text) as work_id,
                   f.user_id,
                   f.slot::integer as slot,
                   coalesce(nullif(btrim(concat_ws(' ', pr.fname, pr.lname)), ''), 'CFSI Student') as author,
                   f.caption as title,
                   ''::text as description,
                   null::text as group_title,
                   null::text as file_name,
                   'image'::text as category,
                   f.image_url as file_url,
                   null::text as storage_path,
                   true as is_public,
                   f.safety_override,
                   null::timestamptz as created_at
            from public.featured f
            left join public.profiles pr on pr.id = f.user_id
        ) works
        order by works.created_at desc nulls last;
end;
$$;

revoke all on function public.admin_safety_works() from public, anon, authenticated;
grant execute on function public.admin_safety_works() to authenticated;

-- 3) Admin: restore a work so it can appear publicly again ----------------
create or replace function public.admin_set_safety_override(
    p_kind text,
    p_work_id text,
    p_user_id uuid,
    p_slot integer,
    p_override boolean
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
    if auth.uid() is null or not public.is_admin() then
        raise exception using errcode = '42501', message = 'Admin access required.';
    end if;

    if p_kind = 'project' then
        update public.projects
        set safety_override = coalesce(p_override, false)
        where id::text = p_work_id;
    elsif p_kind = 'featured' then
        update public.featured
        set safety_override = coalesce(p_override, false)
        where user_id = p_user_id
          and slot = p_slot;
    else
        raise exception using errcode = '22023', message = 'Unknown work type.';
    end if;

    if not found then
        raise exception using errcode = 'P0002', message = 'That work could not be found.';
    end if;
end;
$$;

revoke all on function public.admin_set_safety_override(text, text, uuid, integer, boolean)
    from public, anon, authenticated;
grant execute on function public.admin_set_safety_override(text, text, uuid, integer, boolean)
    to authenticated;

-- 4) Admin: delete a work permanently ------------------------------------
create or replace function public.admin_delete_safety_work(
    p_kind text,
    p_work_id text,
    p_user_id uuid,
    p_slot integer
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
    if auth.uid() is null or not public.is_admin() then
        raise exception using errcode = '42501', message = 'Admin access required.';
    end if;

    if p_kind = 'project' then
        delete from public.projects where id::text = p_work_id;
    elsif p_kind = 'featured' then
        delete from public.featured
        where user_id = p_user_id
          and slot = p_slot;
    else
        raise exception using errcode = '22023', message = 'Unknown work type.';
    end if;

    if not found then
        raise exception using errcode = 'P0002', message = 'That work could not be found.';
    end if;
end;
$$;

revoke all on function public.admin_delete_safety_work(text, text, uuid, integer)
    from public, anon, authenticated;
grant execute on function public.admin_delete_safety_work(text, text, uuid, integer)
    to authenticated;

-- 5) Admins may remove the stored file of a deleted project --------------
drop policy if exists "uploads_admin_delete" on storage.objects;
create policy "uploads_admin_delete"
    on storage.objects for delete
    to authenticated
    using (
        bucket_id = 'uploads'
        and exists (
            select 1 from public.profiles p
            where p.id = auth.uid()
              and p.role = 'admin'
        )
    );

-- 6) Verification helper ---------------------------------------------------
select
    exists (select 1 from information_schema.columns
            where table_schema = 'public' and table_name = 'projects'
              and column_name = 'safety_override') as projects_override_column,
    exists (select 1 from information_schema.columns
            where table_schema = 'public' and table_name = 'featured'
              and column_name = 'safety_override') as featured_override_column,
    exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname = 'admin_safety_works') as list_function,
    exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname = 'admin_set_safety_override') as restore_function,
    exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname = 'admin_delete_safety_work') as delete_function,
    exists (select 1 from pg_policies
            where schemaname = 'storage' and tablename = 'objects'
              and policyname = 'uploads_admin_delete') as storage_delete_policy;

commit;

-- 7) Refresh the API schema cache so the RPCs are callable immediately ----
-- PostgREST answers "Could not find the function ... in the schema cache"
-- until it reloads. This runs after COMMIT, so it always takes effect.
notify pgrst, 'reload schema';

-- =========================================================
-- Unique account names + parent/child link limits
-- Run this in the Supabase SQL Editor AFTER parent_links.sql.
-- Safe to run more than once.
--
-- Rules installed here:
--   1. One full name (first + middle + last) can belong to
--      only one account. A second account with the same name
--      is blocked, and the name cannot be changed to a name
--      that another account already uses.
--   2. One student can connect at most 2 parent accounts.
--   3. One parent account can connect at most 5 children.
-- =========================================================

begin;

-- 1) Normalized full name ------------------------------------------------
-- "  Juan ", "REYES", " cruz " -> "juan|reyes|cruz"
create or replace function public.profile_name_key(
    p_fname text,
    p_mname text,
    p_lname text
)
returns text
language sql
immutable
as $$
    select lower(trim(coalesce(p_fname, ''))) || '|' ||
           lower(trim(coalesce(p_mname, ''))) || '|' ||
           lower(trim(coalesce(p_lname, '')));
$$;

revoke all on function public.profile_name_key(text, text, text) from public;

-- 2) Public check used by the sign-up pages ------------------------------
create or replace function public.is_profile_name_taken(
    p_fname text,
    p_mname text default null,
    p_lname text default null,
    p_exclude uuid default null
)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    select
        coalesce(trim(p_fname), '') <> ''
        and exists (
            select 1
            from public.profiles p
            where public.profile_name_key(p.fname, p.mname, p.lname)
                  = public.profile_name_key(p_fname, p_mname, p_lname)
              and (p_exclude is null or p.id <> p_exclude)
        );
$$;

revoke all on function public.is_profile_name_taken(text, text, text, uuid)
    from public;
grant execute on function public.is_profile_name_taken(text, text, text, uuid)
    to anon, authenticated;

-- 3) Server-side guard: block a duplicate name on insert or edit ---------
create or replace function public.enforce_unique_profile_name()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
    if coalesce(trim(new.fname), '') = '' then
        return new;
    end if;

    if exists (
        select 1
        from public.profiles p
        where p.id <> new.id
          and public.profile_name_key(p.fname, p.mname, p.lname)
              = public.profile_name_key(new.fname, new.mname, new.lname)
    ) then
        raise exception using
            errcode = '23505',
            message = 'That name is already used by another account. Add your middle name or check your spelling.';
    end if;

    return new;
end;
$$;

drop trigger if exists profiles_unique_full_name on public.profiles;
create trigger profiles_unique_full_name
    before insert or update of fname, mname, lname on public.profiles
    for each row execute function public.enforce_unique_profile_name();

revoke all on function public.enforce_unique_profile_name()
    from public, anon, authenticated;

-- 4) Stronger guard: a unique index on the same name key -----------------
-- If old accounts already share a name, the index is skipped and the
-- trigger above still blocks every new duplicate.
do $$
begin
    begin
        create unique index if not exists profiles_unique_full_name_idx
            on public.profiles (
                public.profile_name_key(fname, mname, lname)
            )
            where fname is not null and trim(fname) <> '';
    exception when unique_violation then
        raise notice 'Old accounts already share a name, so the unique index was skipped. The trigger still blocks new duplicate names.';
    end;
end $$;

-- 5) Parent link: 2 parents per student, 5 children per parent -----------
create or replace function public.request_parent_link(p_code text, p_message text default null)
returns public.parent_links
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_parent   uuid := auth.uid();
    v_student  uuid;
    v_code     text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
    v_row      public.parent_links;
    v_children integer;
    v_parents  integer;
begin
    if v_parent is null then
        raise exception 'Please log in first.';
    end if;

    if v_code = '' then
        raise exception 'Enter your child''s Parent Link Code.';
    end if;

    select user_id into v_student
    from public.parent_link_codes
    where regexp_replace(code, '[^A-Za-z0-9]', '', 'g') = v_code
    limit 1;

    if v_student is null then
        raise exception 'That Parent Link Code was not found. Check the code with your child.';
    end if;

    if v_student = v_parent then
        raise exception 'You cannot link your own account.';
    end if;

    if not exists (
        select 1 from public.profiles
        where id = v_parent and role = 'parent'
    ) then
        raise exception 'Only parent accounts can request a child link.';
    end if;

    select * into v_row
    from public.parent_links
    where parent_id = v_parent and student_id = v_student;

    if v_row.id is not null and v_row.status = 'approved' then
        return v_row;
    end if;

    select count(distinct l.student_id) into v_children
    from public.parent_links l
    where l.parent_id = v_parent
      and l.status in ('pending', 'approved')
      and (v_row.id is null or l.id <> v_row.id);

    if v_children >= 5 then
        raise exception 'One parent account can connect up to 5 children. Remove one child first.';
    end if;

    select count(distinct l.parent_id) into v_parents
    from public.parent_links l
    where l.student_id = v_student
      and l.status in ('pending', 'approved')
      and (v_row.id is null or l.id <> v_row.id);

    if v_parents >= 2 then
        raise exception 'One student can connect up to 2 parents. Remove one parent first.';
    end if;

    if v_row.id is not null then
        update public.parent_links
           set status = 'pending',
               message = nullif(trim(coalesce(p_message, '')), ''),
               created_at = now(),
               responded_at = null
         where id = v_row.id
         returning * into v_row;

        return v_row;
    end if;

    insert into public.parent_links (parent_id, student_id, message)
    values (v_parent, v_student, nullif(trim(coalesce(p_message, '')), ''))
    returning * into v_row;

    return v_row;
end;
$$;

-- 6) Approving a request must also respect the limits --------------------
create or replace function public.respond_parent_link(p_link_id bigint, p_approve boolean)
returns public.parent_links
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_row    public.parent_links;
    v_parent uuid;
begin
    if auth.uid() is null then
        raise exception 'Please log in first.';
    end if;

    if not exists (
        select 1 from public.profiles
        where id = auth.uid() and role = 'student'
    ) then
        raise exception 'Only student accounts can respond to a parent request.';
    end if;

    select parent_id into v_parent
    from public.parent_links
    where id = p_link_id and student_id = auth.uid();

    if v_parent is null then
        raise exception 'Link request not found.';
    end if;

    if p_approve then
        if (
            select count(*)
            from public.parent_links
            where student_id = auth.uid()
              and status = 'approved'
              and id <> p_link_id
        ) >= 2 then
            raise exception 'One student can connect up to 2 parents. Remove one parent first.';
        end if;

        if (
            select count(*)
            from public.parent_links
            where parent_id = v_parent
              and status = 'approved'
              and id <> p_link_id
        ) >= 5 then
            raise exception 'One parent account can connect up to 5 children.';
        end if;
    end if;

    update public.parent_links
       set status = case when p_approve then 'approved' else 'declined' end,
           responded_at = now()
     where id = p_link_id
       and student_id = auth.uid()
     returning * into v_row;

    if v_row.id is null then
        raise exception 'Link request not found.';
    end if;

    return v_row;
end;
$$;

revoke execute on function public.request_parent_link(text, text) from public, anon;
revoke execute on function public.respond_parent_link(bigint, boolean) from public, anon;
grant execute on function public.request_parent_link(text, text) to authenticated;
grant execute on function public.respond_parent_link(bigint, boolean) to authenticated;

notify pgrst, 'reload schema';

commit;

-- Quick check
select
    public.is_profile_name_taken('Juan', 'Reyes', 'Cruz') as sample_name_taken,
    (select count(*) from public.profiles p
      where public.profile_name_key(p.fname, p.mname, p.lname) in (
          select public.profile_name_key(q.fname, q.mname, q.lname)
          from public.profiles q
          group by public.profile_name_key(q.fname, q.mname, q.lname)
          having count(*) > 1
      )) as accounts_with_duplicate_name,
    (select count(*) from public.parent_links where status in ('pending', 'approved')) as active_links;

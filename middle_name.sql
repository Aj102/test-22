-- =========================================================
-- Student profile directories v2
-- Run this in the Supabase SQL Editor (safe to run more than once).
--
-- Adds a profiles.mname column, copies the middle name from sign-up
-- metadata when the profile row is created, and exposes student names
-- plus grade, strand, and section for the Teacher Review Desk and
-- Community Showcase without making the profiles table publicly readable.
-- =========================================================

-- 1) Optional middle name column ---------------------------------------
alter table public.profiles
    add column if not exists mname text;

-- 2) The sign-up trigger is owned by teacher_invites.sql ------------------
-- It already includes mname and atomically verifies teacher invite codes.
-- Keeping that definition in one place prevents older scripts from silently
-- restoring unrestricted teacher signup.

-- 3) Back-fill from metadata for accounts created after the app update
--    but before this script was run -------------------------------------
update public.profiles p
set mname = nullif(u.raw_user_meta_data->>'mname', '')
from auth.users u
where u.id = p.id
  and p.mname is null
  and coalesce(u.raw_user_meta_data->>'mname', '') <> '';

-- 4) Student directory (Community Showcase + Teacher Review Desk) --------
--    The return shape changes in v2, so drop the old function first.
--    Older accounts may have class data only in signup metadata, so use it
--    when the corresponding profile column is empty.
drop function if exists public.student_name_directory();

create or replace function public.student_name_directory()
returns table (
    id      uuid,
    fname   text,
    mname   text,
    lname   text,
    grade   text,
    strand  text,
    section text
)
language sql
security definer
stable
set search_path = public, pg_temp
as $$
    select p.id,
           p.fname,
           p.mname,
           p.lname,
           coalesce(nullif(p.grade, ''), nullif(u.raw_user_meta_data ->> 'grade', '')) as grade,
           coalesce(nullif(p.strand, ''), nullif(u.raw_user_meta_data ->> 'strand', '')) as strand,
           coalesce(nullif(p.section, ''), nullif(u.raw_user_meta_data ->> 'section', '')) as section
    from public.profiles p
    left join auth.users u on u.id = p.id
    where p.role = 'student'
      and exists (
          select 1
          from public.profiles caller
          where caller.id = auth.uid()
            and caller.role in ('teacher', 'admin')
      );
$$;

revoke all on function public.student_name_directory() from public, anon;
grant execute on function public.student_name_directory() to authenticated;

-- 5) Community Showcase directory with the same class fallback ------------
drop function if exists public.community_directory();

create or replace function public.community_directory()
returns table (
    id      uuid,
    fname   text,
    lname   text,
    grade   text,
    strand  text,
    section text
)
language sql
security definer
stable
set search_path = public, pg_temp
as $$
    select p.id,
           p.fname,
           p.lname,
           coalesce(nullif(p.grade, ''), nullif(u.raw_user_meta_data ->> 'grade', '')) as grade,
           coalesce(nullif(p.strand, ''), nullif(u.raw_user_meta_data ->> 'strand', '')) as strand,
           coalesce(nullif(p.section, ''), nullif(u.raw_user_meta_data ->> 'section', '')) as section
    from public.profiles p
    left join auth.users u on u.id = p.id
    where p.role = 'student'
      and exists (
          select 1 from public.projects project
          where project.user_id = p.id
            and project.is_public = true
      )
    order by p.lname nulls last, p.fname nulls last;
$$;

revoke all on function public.community_directory() from public, anon;
grant execute on function public.community_directory() to anon, authenticated;

notify pgrst, 'reload schema';

-- Quick check
select count(*) filter (where p.mname is not null) as profiles_with_middle_name,
       count(*) as profiles_total,
       count(*) filter (
           where p.role = 'student'
             and coalesce(nullif(p.section, ''), nullif(u.raw_user_meta_data ->> 'section', '')) is null
       ) as students_without_section
from public.profiles p
left join auth.users u on u.id = p.id;

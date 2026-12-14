-- =========================================================
-- Community Showcase: public student names and profile photos
-- Run in Supabase SQL Editor. Safe to run more than once.
--
-- Why: the Community page could only name students who had a public
-- project. Students shown only through Featured Works appeared as
-- "CFSI Student" and had no photo.
--
-- This rebuilds community_directory() so it returns the name, middle
-- name, grade/strand/section and profile photo of every student who
-- has public work (a public project OR a featured slot). Students with
-- no public work stay hidden.
-- =========================================================

begin;

drop function if exists public.community_directory();

create or replace function public.community_directory()
returns table (
    id         uuid,
    fname      text,
    mname      text,
    lname      text,
    grade      text,
    strand     text,
    section    text,
    avatar_url text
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
           coalesce(nullif(p.section, ''), nullif(u.raw_user_meta_data ->> 'section', '')) as section,
           nullif(p.avatar_url, '') as avatar_url
    from public.profiles p
    left join auth.users u on u.id = p.id
    where p.role = 'student'
      and (
          exists (
              select 1 from public.projects project
              where project.user_id = p.id
                and project.is_public = true
          )
          or exists (
              select 1 from public.featured f
              where f.user_id = p.id
          )
      )
    order by p.lname nulls last, p.fname nulls last;
$$;

revoke all on function public.community_directory() from public, anon;
grant execute on function public.community_directory() to anon, authenticated;

notify pgrst, 'reload schema';

commit;

-- Quick check: students shown in the Community page.
select id, fname, mname, lname, grade, strand, section, avatar_url
from public.community_directory()
order by lname nulls last, fname nulls last;

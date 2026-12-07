-- =========================================================
-- School email domain change: @fatima.edu.ph -> @cfsieducation.com
-- (students only; teachers and parents may use personal email)
-- Run once in the Supabase SQL Editor (safe to run more than once).
--
-- Only replaces the enforcement function; no tables are touched.
-- =========================================================

create or replace function public.enforce_student_email_domain()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  meta_role text := coalesce(new.raw_user_meta_data ->> 'role', 'student');
begin
  -- Ignore updates that do not touch the email (last_sign_in_at, metadata, confirmation, etc.)
  if tg_op = 'UPDATE' and new.email is not distinct from old.email then
    return new;
  end if;

  if meta_role = 'student'
     and (new.email is null or new.email !~* '^[a-z0-9._%+-]+@cfsieducation\.com$') then
    raise exception 'Student accounts must use an @cfsieducation.com email address.'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

notify pgrst, 'reload schema';

-- Quick check: accounts still on the old domain (they will be blocked at
-- login until their email is changed in Authentication -> Users).
select id, email, raw_user_meta_data ->> 'role' as role, created_at
from auth.users
where lower(email) like '%@fatima.edu.ph'
order by created_at;

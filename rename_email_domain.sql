-- =========================================================
-- Rename existing @fatima.edu.ph accounts to @cfsieducation.com
-- Run in the Supabase SQL Editor.
--
-- ORDER MATTERS: run email_domain.sql first (it updates the validation
-- trigger). With the old trigger still active, step 1 would be rejected.
--
-- Everything runs in one transaction: if any statement fails (for example
-- an @cfsieducation.com address that already exists), nothing is changed.
-- =========================================================

begin;

-- 0) Conflicts. If either query returns rows, stop and resolve those
--    accounts manually first; otherwise the unique email constraint will
--    abort the whole rename.
select f.id, f.email as old_email, c.email as existing_new_email
from auth.users f
join auth.users c
  on lower(c.email) = lower(replace(f.email, '@fatima.edu.ph', '@cfsieducation.com'))
where lower(f.email) like '%@fatima.edu.ph';

select p.id, p.email as old_email, q.email as existing_new_email
from public.profiles p
join public.profiles q
  on lower(q.email) = lower(replace(p.email, '@fatima.edu.ph', '@cfsieducation.com'))
where lower(p.email) like '%@fatima.edu.ph';

-- 1) Auth account email — this is what logins use.
update auth.users
set email = lower(replace(email, '@fatima.edu.ph', '@cfsieducation.com'))
where lower(email) like '%@fatima.edu.ph';

-- 2) The email identity row GoTrue exposes (identity list / email checks).
update auth.identities
set identity_data = jsonb_set(
        identity_data,
        '{email}',
        to_jsonb(lower(replace(identity_data ->> 'email', '@fatima.edu.ph', '@cfsieducation.com')))
    )
where provider = 'email'
  and lower(identity_data ->> 'email') like '%@fatima.edu.ph';

-- 3) The profiles copy read by the app's login check.
update public.profiles
set email = lower(replace(email, '@fatima.edu.ph', '@cfsieducation.com'))
where lower(email) like '%@fatima.edu.ph';

-- 4) The retired teacher roster, if it still exists.
do $$
begin
  if to_regclass('public.teacher_roster') is not null then
    update public.teacher_roster
    set email = lower(replace(email, '@fatima.edu.ph', '@cfsieducation.com'))
    where lower(email) like '%@fatima.edu.ph';
  end if;
end $$;

commit;

-- Verify: should return no rows.
select id, email, raw_user_meta_data ->> 'role' as role
from auth.users
where lower(email) like '%@fatima.edu.ph';

-- =========================================================
-- Access permission hardening v1 (2026-11-27)
-- Run AFTER teacher_invites.sql, student_registration.sql,
-- teacher_reviews.sql, parent_links.sql, privacy_sharing.sql,
-- notifications.sql, and middle_name.sql.
-- Safe to run more than once.
--
-- Keeps privileged database actions blocked until a provisioned
-- account changes its temporary password. The flag is server-side
-- and cannot be cleared by editing user metadata.
-- =========================================================

begin;

-- 1) Server-side first-login flag -----------------------------------------
alter table public.profiles
    add column if not exists must_change_password boolean not null default false;

update public.profiles p
set must_change_password = true
from auth.users u
where u.id = p.id
  and lower(coalesce(u.raw_user_meta_data ->> 'must_change_password', ''))
      in ('true', 't', '1');

create or replace function public.password_change_required()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    select coalesce((
        select p.must_change_password
        from public.profiles p
        where p.id = auth.uid()
    ), false);
$$;

revoke all on function public.password_change_required()
    from public, anon, authenticated;

-- 2) Keep the flag in sync with auth users --------------------------------
create or replace function public.sync_profile_password_change_state()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_required boolean := false;
begin
    if tg_op = 'INSERT' then
        v_required := lower(coalesce(new.raw_user_meta_data ->> 'must_change_password', ''))
            in ('true', 't', '1');

        update public.profiles
        set must_change_password = v_required
        where id = new.id;
    elsif new.encrypted_password is distinct from old.encrypted_password then
        update public.profiles
        set must_change_password = false
        where id = new.id;
    end if;

    return new;
end;
$$;

drop trigger if exists sync_profile_password_change_state on auth.users;
create trigger sync_profile_password_change_state
    after insert or update of encrypted_password on auth.users
    for each row execute function public.sync_profile_password_change_state();

revoke all on function public.sync_profile_password_change_state()
    from public, anon, authenticated;

-- 3) Prevent users from clearing the flag themselves ----------------------
create or replace function public.guard_profile_password_change()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
    if new.must_change_password is distinct from old.must_change_password
       and session_user not in ('postgres', 'supabase_auth_admin')
       and current_user <> 'postgres' then
        raise exception 'The password-change requirement cannot be changed directly.'
            using errcode = '42501';
    end if;

    return new;
end;
$$;

drop trigger if exists profiles_guard_password_change on public.profiles;
create trigger profiles_guard_password_change
    before update on public.profiles
    for each row execute function public.guard_profile_password_change();

revoke all on function public.guard_profile_password_change()
    from public, anon, authenticated;

-- 4) Block privileged writes until the password is changed -----------------
create or replace function public.enforce_password_change_complete()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
    if public.password_change_required() then
        raise exception 'Please change your temporary password before using this feature.'
            using errcode = '42501';
    end if;

    return new;
end;
$$;

revoke all on function public.enforce_password_change_complete()
    from public, anon, authenticated;

do $$
begin
    if to_regclass('public.teacher_invites') is not null then
        drop trigger if exists teacher_invites_require_password_change on public.teacher_invites;
        create trigger teacher_invites_require_password_change
            before insert or update on public.teacher_invites
            for each row execute function public.enforce_password_change_complete();
    end if;

    if to_regclass('public.student_invites') is not null then
        drop trigger if exists student_invites_require_password_change on public.student_invites;
        create trigger student_invites_require_password_change
            before insert or update on public.student_invites
            for each row execute function public.enforce_password_change_complete();
    end if;

    if to_regclass('public.student_registration_settings') is not null then
        drop trigger if exists student_registration_require_password_change on public.student_registration_settings;
        create trigger student_registration_require_password_change
            before insert or update on public.student_registration_settings
            for each row execute function public.enforce_password_change_complete();
    end if;

    if to_regclass('public.teacher_reviews') is not null then
        drop trigger if exists teacher_reviews_require_password_change on public.teacher_reviews;
        create trigger teacher_reviews_require_password_change
            before insert or update on public.teacher_reviews
            for each row execute function public.enforce_password_change_complete();
    end if;
end $$;

-- 5) Service-role access used by the create-teacher-account Edge Function --
-- The function reads the caller's profile and can revoke an invite on rollback.
grant usage on schema public to service_role;
grant select on table public.profiles to service_role;

do $$
begin
    if to_regclass('public.teacher_invites') is not null then
        execute 'grant select, update on table public.teacher_invites to service_role';
    end if;
end $$;

notify pgrst, 'reload schema';

commit;

-- Quick check
select
    (select count(*) from public.profiles where must_change_password) as accounts_requiring_password_change,
    (select count(*) from pg_trigger
      where tgrelid = 'auth.users'::regclass
        and tgname = 'sync_profile_password_change_state'
        and not tgisinternal) as password_sync_trigger,
    (select count(*) from pg_trigger
      where tgrelid = 'public.profiles'::regclass
        and tgname = 'profiles_guard_password_change'
        and not tgisinternal) as password_guard_trigger,
    has_table_privilege('service_role', 'public.profiles', 'SELECT') as service_role_can_read_profiles;

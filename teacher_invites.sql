-- =========================================================
-- Teacher invite codes v1 (2026-11-27)
-- Run this in the Supabase SQL Editor after the existing schema.
--
-- Admins generate expiring, one-time codes. Only a SHA-256 hash is stored.
-- Teacher signup consumes the code inside the auth.users insert trigger,
-- so invalid, expired, revoked, reused, or concurrent claims roll back the
-- entire account creation instead of leaving a teacher profile behind.
-- =========================================================

begin;

-- 1) Roles ---------------------------------------------------------------
alter table public.profiles
    drop constraint if exists profiles_role_check;

alter table public.profiles
    add constraint profiles_role_check
    check (role in ('student', 'teacher', 'parent', 'admin'));

-- 2) Invite storage ------------------------------------------------------
create table if not exists public.teacher_invites (
    id          uuid primary key default gen_random_uuid(),
    code_hash   text not null unique,
    code_hint   text not null,
    created_by  uuid references auth.users(id) on delete set null,
    created_at  timestamptz not null default now(),
    expires_at  timestamptz not null,
    used_at     timestamptz,
    used_by     uuid references auth.users(id) on delete set null,
    revoked_at  timestamptz,
    check (expires_at > created_at)
);

create index if not exists teacher_invites_active_idx
    on public.teacher_invites (expires_at)
    where used_at is null and revoked_at is null;

create index if not exists teacher_invites_created_idx
    on public.teacher_invites (created_at desc);

alter table public.teacher_invites enable row level security;
revoke all on table public.teacher_invites from public, anon, authenticated;

-- 3) Server-side admin check --------------------------------------------
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    select exists (
        select 1
        from public.profiles p
        where p.id = auth.uid()
          and p.role = 'admin'
    );
$$;

revoke all on function public.is_admin() from public, anon, authenticated;

-- Profile writes cannot grant staff privileges. The signup trigger may insert
-- a teacher only after that teacher's invite has been consumed for the same ID.
create or replace function public.guard_profile_role()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
    if tg_op = 'INSERT' then
        if new.role = 'teacher' and exists (
            select 1 from public.teacher_invites i where i.used_by = new.id and i.used_at is not null
        ) then
            return new;
        end if;

        if new.role in ('teacher', 'admin') and session_user <> 'postgres' then
            raise exception using errcode = '42501', message = 'This profile role cannot be assigned directly.';
        end if;
    elsif new.role is distinct from old.role then
        if session_user <> 'postgres' and not public.is_admin() then
            raise exception using errcode = '42501', message = 'Admin access is required to change an account role.';
        end if;
    end if;

    return new;
end;
$$;

drop trigger if exists profiles_guard_role on public.profiles;
create trigger profiles_guard_role
    before insert or update on public.profiles
    for each row execute function public.guard_profile_role();

revoke all on function public.guard_profile_role() from public, anon, authenticated;

-- 4) Admin: generate a code ---------------------------------------------
create or replace function public.generate_teacher_invite(p_valid_hours integer default 168)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_admin       uuid := auth.uid();
    v_expires_at  timestamptz;
    v_body        text;
    v_random      text;
    v_code        text;
    v_hash        text;
    v_id          uuid;
    v_attempt     integer;
begin
    if v_admin is null or not public.is_admin() then
        raise exception using errcode = '42501', message = 'Admin access required.';
    end if;

    if p_valid_hours is null or p_valid_hours < 1 or p_valid_hours > 720 then
        raise exception using errcode = '22023', message = 'Invite validity must be between 1 hour and 30 days.';
    end if;

    v_expires_at := now() + make_interval(hours => p_valid_hours);

    for v_attempt in 1..5 loop
        v_random := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
        v_body := upper(substr(v_random, 1, 12) || substr(v_random, 50, 12));
        v_code := 'TCH-' || substr(v_body, 1, 6) || '-' || substr(v_body, 7, 6)
                  || '-' || substr(v_body, 13, 6) || '-' || substr(v_body, 19, 6);
        v_hash := encode(sha256(convert_to(replace(v_code, '-', ''), 'UTF8')), 'hex');

        begin
            insert into public.teacher_invites (code_hash, code_hint, created_by, expires_at)
            values (v_hash, substr(v_code, -6), v_admin, v_expires_at)
            returning id into v_id;

            return jsonb_build_object(
                'id', v_id,
                'code', v_code,
                'expires_at', v_expires_at
            );
        exception when unique_violation then
            v_id := null;
        end;
    end loop;

    raise exception using errcode = '55000', message = 'Could not generate a unique invite code. Try again.';
end;
$$;

-- 5) Admin: list and revoke codes ---------------------------------------
create or replace function public.admin_teacher_invites()
returns table (
    id              uuid,
    code_hint       text,
    created_at      timestamptz,
    expires_at      timestamptz,
    used_at         timestamptz,
    used_by         uuid,
    used_by_email   text,
    revoked_at      timestamptz,
    invite_status   text
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    select i.id,
           i.code_hint,
           i.created_at,
           i.expires_at,
           i.used_at,
           i.used_by,
           u.email,
           i.revoked_at,
           case
               when i.used_at is not null then 'used'
               when i.revoked_at is not null then 'revoked'
               when i.expires_at <= now() then 'expired'
               else 'active'
           end
    from public.teacher_invites i
    left join auth.users u on u.id = i.used_by
    where public.is_admin()
    order by i.created_at desc
    limit 100;
$$;

create or replace function public.revoke_teacher_invite(p_invite_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_id uuid;
begin
    if auth.uid() is null or not public.is_admin() then
        raise exception using errcode = '42501', message = 'Admin access required.';
    end if;

    update public.teacher_invites
    set revoked_at = now()
    where id = p_invite_id
      and used_at is null
      and revoked_at is null
    returning id into v_id;

    if v_id is null then
        raise exception using errcode = 'P0002', message = 'This invite is no longer active.';
    end if;

    return jsonb_build_object('success', true, 'id', v_id);
end;
$$;

-- 6) Public precheck (advisory only; the trigger is authoritative) --------
create or replace function public.check_teacher_invite(p_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
    v_normalized text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Z0-9]', '', 'g'));
    v_expires_at timestamptz;
begin
    if v_normalized !~ '^TCH[0-9A-F]{24}$' then
        return jsonb_build_object('valid', false, 'message', 'Enter a valid Teacher Invite Code.');
    end if;

    select i.expires_at into v_expires_at
    from public.teacher_invites i
    where i.code_hash = encode(sha256(convert_to(v_normalized, 'UTF8')), 'hex')
      and i.used_at is null
      and i.revoked_at is null
      and i.expires_at > now();

    if not found then
        return jsonb_build_object(
            'valid', false,
            'message', 'Teacher invite code is invalid, expired, revoked, or already used.'
        );
    end if;

    return jsonb_build_object('valid', true, 'expires_at', v_expires_at);
end;
$$;

-- 7) Atomic consumption used only by the signup trigger ------------------
create or replace function public.consume_teacher_invite(p_user_id uuid, p_code text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_normalized text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Z0-9]', '', 'g'));
    v_invite_id uuid;
begin
    if v_normalized !~ '^TCH[0-9A-F]{24}$' then
        raise exception using errcode = 'P0001', message = 'Teacher invite code is required.';
    end if;

    update public.teacher_invites
    set used_at = now(),
        used_by = p_user_id
    where code_hash = encode(sha256(convert_to(v_normalized, 'UTF8')), 'hex')
      and used_at is null
      and revoked_at is null
      and expires_at > now()
    returning id into v_invite_id;

    if v_invite_id is null then
        raise exception using errcode = 'P0001',
            message = 'Teacher invite code is invalid, expired, revoked, or already used.';
    end if;
end;
$$;

-- 8) Signup trigger: no valid invite means no auth user or profile --------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    meta_role text := coalesce(new.raw_user_meta_data ->> 'role', 'student');
begin
    if exists (select 1 from public.profiles where id = new.id) then
        return new;
    end if;

    if meta_role = 'teacher' then
        perform public.consume_teacher_invite(new.id, new.raw_user_meta_data ->> 'teacher_invite_code');
    elsif meta_role not in ('student', 'parent') then
        meta_role := 'student';
    end if;

    insert into public.profiles (id, fname, mname, lname, bdate, age, sex, strand, grade, section, email, role)
    values (
        new.id,
        coalesce(nullif(new.raw_user_meta_data->>'fname', ''), 'Student'),
        nullif(new.raw_user_meta_data->>'mname', ''),
        coalesce(nullif(new.raw_user_meta_data->>'lname', ''), ''),
        nullif(new.raw_user_meta_data->>'bdate', '')::date,
        nullif(new.raw_user_meta_data->>'age', '')::int,
        -- The profiles column is still named `sex` for compatibility;
        -- new clients send the `gender` metadata key.
        coalesce(nullif(new.raw_user_meta_data->>'gender', ''), nullif(new.raw_user_meta_data->>'sex', '')),
        coalesce(nullif(new.raw_user_meta_data->>'strand', ''), 'ICT'),
        nullif(new.raw_user_meta_data->>'grade', ''),
        nullif(new.raw_user_meta_data->>'section', ''),
        new.email,
        meta_role
    );

    return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
    after insert on auth.users
    for each row execute function public.handle_new_user();

-- 9) Function permissions -------------------------------------------------
revoke all on function public.generate_teacher_invite(integer) from public, anon;
revoke all on function public.admin_teacher_invites() from public, anon;
revoke all on function public.revoke_teacher_invite(uuid) from public, anon;
revoke all on function public.check_teacher_invite(text) from public, anon;
revoke all on function public.consume_teacher_invite(uuid, text) from public, anon, authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;

grant execute on function public.generate_teacher_invite(integer) to authenticated;
grant execute on function public.admin_teacher_invites() to authenticated;
grant execute on function public.revoke_teacher_invite(uuid) to authenticated;
grant execute on function public.check_teacher_invite(text) to anon, authenticated;

commit;

notify pgrst, 'reload schema';

-- First-admin setup (run manually once, replacing the UUID with a trusted
-- account that has already signed up and confirmed its email):
--
-- update public.profiles set role = 'admin' where id = 'PASTE-ACCOUNT-UUID';
-- update auth.users
-- set raw_user_meta_data = jsonb_set(raw_user_meta_data, '{role}', '"admin"', true)
-- where id = 'PASTE-ACCOUNT-UUID';
--
-- Find the account UUID if needed:
-- select id, email from auth.users order by created_at;

-- Quick check
select
    (select count(*) from public.teacher_invites) as total_invites,
    (select count(*) from public.teacher_invites where used_at is null and revoked_at is null and expires_at > now()) as active_invites,
    (select count(*) from public.profiles where role = 'admin') as admin_accounts;

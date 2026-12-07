-- =========================================================
-- Student registration window + invite/class codes v1
-- Run this in the Supabase SQL Editor AFTER teacher_invites.sql.
-- Safe to run more than once.
--
-- Open: normal student sign-up (default, preserves current behavior).
-- Closed: student sign-up requires a valid, server-verified code.
-- Parent and teacher account creation are not affected.
-- =========================================================

begin;

-- 1) Persistent registration setting ------------------------------------
create table if not exists public.student_registration_settings (
    id                boolean primary key default true check (id),
    registration_open boolean not null default true,
    updated_by        uuid references auth.users(id) on delete set null,
    updated_at        timestamptz not null default now()
);

insert into public.student_registration_settings (id, registration_open)
values (true, true)
on conflict (id) do nothing;

alter table public.student_registration_settings enable row level security;
revoke all on table public.student_registration_settings from public, anon, authenticated;

-- 2) Student invite/class code storage ----------------------------------
create table if not exists public.student_invites (
    id          uuid primary key default gen_random_uuid(),
    code_hash   text not null unique,
    code_hint   text not null,
    created_by  uuid references auth.users(id) on delete set null,
    created_at  timestamptz not null default now(),
    expires_at  timestamptz not null,
    max_uses    integer not null default 1 check (max_uses between 1 and 200),
    use_count   integer not null default 0 check (use_count between 0 and max_uses),
    grade       text,
    strand      text,
    section     text,
    revoked_at  timestamptz,
    check (expires_at > created_at),
    check (grade is null or char_length(trim(grade)) between 1 and 20),
    check (strand is null or char_length(trim(strand)) between 1 and 40),
    check (section is null or char_length(trim(section)) between 1 and 80)
);

create index if not exists student_invites_active_idx
    on public.student_invites (expires_at)
    where revoked_at is null and use_count < max_uses;

create index if not exists student_invites_created_idx
    on public.student_invites (created_at desc);

create table if not exists public.student_invite_uses (
    invite_id  uuid not null references public.student_invites(id) on delete cascade,
    user_id    uuid not null unique references auth.users(id) on delete cascade,
    used_at    timestamptz not null default now(),
    primary key (invite_id, user_id)
);

alter table public.student_invites enable row level security;
alter table public.student_invite_uses enable row level security;
revoke all on table public.student_invites from public, anon, authenticated;
revoke all on table public.student_invite_uses from public, anon, authenticated;

-- 3) Public status used by the sign-up page -----------------------------
create or replace function public.student_registration_status()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    select jsonb_build_object(
        'open', coalesce((
            select s.registration_open
            from public.student_registration_settings s
            where s.id = true
        ), true),
        'updated_at', (
            select s.updated_at
            from public.student_registration_settings s
            where s.id = true
        )
    );
$$;

-- 4) Admin: open or close student registration --------------------------
create or replace function public.set_student_registration_open(p_open boolean)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_admin uuid := auth.uid();
begin
    if v_admin is null or not public.is_admin() then
        raise exception using errcode = '42501', message = 'Admin access required.';
    end if;
    if p_open is null then
        raise exception using errcode = '22023', message = 'Choose Open or Closed.';
    end if;

    insert into public.student_registration_settings (id, registration_open, updated_by, updated_at)
    values (true, p_open, v_admin, now())
    on conflict (id) do update
    set registration_open = excluded.registration_open,
        updated_by = excluded.updated_by,
        updated_at = now();

    return jsonb_build_object('open', p_open, 'updated_at', now());
end;
$$;

-- 5) Admin: generate a one-time or limited-use student code ---------------
create or replace function public.generate_student_invite(
    p_valid_hours integer default 168,
    p_max_uses integer default 1,
    p_grade text default null,
    p_strand text default null,
    p_section text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_admin      uuid := auth.uid();
    v_expires_at timestamptz;
    v_body       text;
    v_random     text;
    v_code       text;
    v_hash       text;
    v_id         uuid;
    v_attempt    integer;
    v_grade      text := nullif(upper(trim(coalesce(p_grade, ''))), '');
    v_strand     text := nullif(upper(trim(coalesce(p_strand, ''))), '');
    v_section    text := nullif(trim(coalesce(p_section, '')), '');
begin
    if v_admin is null or not public.is_admin() then
        raise exception using errcode = '42501', message = 'Admin access required.';
    end if;

    if p_valid_hours is null or p_valid_hours < 1 or p_valid_hours > 2160 then
        raise exception using errcode = '22023', message = 'Code validity must be between 1 hour and 90 days.';
    end if;
    if p_max_uses is null or p_max_uses < 1 or p_max_uses > 200 then
        raise exception using errcode = '22023', message = 'Maximum uses must be between 1 and 200.';
    end if;
    if v_grade is not null and v_grade not in ('11', '12') then
        raise exception using errcode = '22023', message = 'Grade must be 11 or 12 when set.';
    end if;
    if v_strand is not null and v_strand not in ('ICT', 'HUMSS', 'ABM') then
        raise exception using errcode = '22023', message = 'Strand must be ICT, HUMSS, or ABM when set.';
    end if;

    v_expires_at := now() + make_interval(hours => p_valid_hours);

    for v_attempt in 1..5 loop
        v_random := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
        v_body := upper(substr(v_random, 1, 12) || substr(v_random, 50, 12));
        v_code := 'STU-' || substr(v_body, 1, 6) || '-' || substr(v_body, 7, 6)
                  || '-' || substr(v_body, 13, 6) || '-' || substr(v_body, 19, 6);
        v_hash := encode(sha256(convert_to(replace(v_code, '-', ''), 'UTF8')), 'hex');

        begin
            insert into public.student_invites (
                code_hash, code_hint, created_by, expires_at,
                max_uses, grade, strand, section
            )
            values (
                v_hash, substr(v_code, -6), v_admin, v_expires_at,
                p_max_uses, v_grade, v_strand, v_section
            )
            returning id into v_id;

            return jsonb_build_object(
                'id', v_id,
                'code', v_code,
                'expires_at', v_expires_at,
                'max_uses', p_max_uses,
                'remaining_uses', p_max_uses,
                'grade', v_grade,
                'strand', v_strand,
                'section', v_section
            );
        exception when unique_violation then
            v_id := null;
        end;
    end loop;

    raise exception using errcode = '55000', message = 'Could not generate a unique student code. Try again.';
end;
$$;

-- 6) Admin: list and revoke student codes --------------------------------
create or replace function public.admin_student_invites()
returns table (
    id             uuid,
    code_hint      text,
    created_at     timestamptz,
    expires_at     timestamptz,
    max_uses       integer,
    use_count      integer,
    remaining_uses integer,
    grade          text,
    strand         text,
    section        text,
    revoked_at     timestamptz,
    invite_status  text
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
    select
        i.id,
        i.code_hint,
        i.created_at,
        i.expires_at,
        i.max_uses,
        i.use_count,
        i.max_uses - i.use_count,
        i.grade,
        i.strand,
        i.section,
        i.revoked_at,
        case
            when i.revoked_at is not null then 'revoked'
            when i.use_count >= i.max_uses then 'used'
            when i.expires_at <= now() then 'expired'
            else 'active'
        end
    from public.student_invites i
    where public.is_admin()
    order by i.created_at desc
    limit 100;
$$;

create or replace function public.revoke_student_invite(p_invite_id uuid)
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

    update public.student_invites
    set revoked_at = now()
    where id = p_invite_id
      and use_count < max_uses
      and revoked_at is null
    returning id into v_id;

    if v_id is null then
        raise exception using errcode = 'P0002', message = 'This student code is no longer active.';
    end if;

    return jsonb_build_object('success', true, 'id', v_id);
end;
$$;

-- 7) Public precheck (advisory; the signup trigger is authoritative) ------
create or replace function public.check_student_invite(
    p_code text,
    p_grade text default null,
    p_strand text default null,
    p_section text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
    v_normalized text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Z0-9]', '', 'g'));
    v_id         uuid;
    v_expires_at timestamptz;
    v_grade      text;
    v_strand     text;
    v_section    text;
    v_remaining  integer;
begin
    if v_normalized !~ '^STU[0-9A-F]{24}$' then
        return jsonb_build_object('valid', false, 'message', 'Enter a valid Student Invite / Class Code.');
    end if;

    select i.id, i.expires_at, i.grade, i.strand, i.section, i.max_uses - i.use_count
    into v_id, v_expires_at, v_grade, v_strand, v_section, v_remaining
    from public.student_invites i
    where i.code_hash = encode(sha256(convert_to(v_normalized, 'UTF8')), 'hex')
      and i.revoked_at is null
      and i.expires_at > now()
      and i.use_count < i.max_uses;

    if v_id is null then
        return jsonb_build_object(
            'valid', false,
            'message', 'Student code is invalid, expired, revoked, or has no remaining uses.'
        );
    end if;

    if v_grade is not null and upper(trim(coalesce(p_grade, ''))) <> v_grade
       or v_strand is not null and upper(trim(coalesce(p_strand, ''))) <> v_strand
       or v_section is not null and upper(trim(coalesce(p_section, ''))) <> upper(v_section) then
        return jsonb_build_object(
            'valid', false,
            'message', 'This code is for a different grade, strand, or section. Check your class details.'
        );
    end if;

    return jsonb_build_object(
        'valid', true,
        'expires_at', v_expires_at,
        'remaining_uses', v_remaining
    );
end;
$$;

-- 8) Atomic redemption used only by the signup trigger -------------------
create or replace function public.consume_student_invite(
    p_user_id uuid,
    p_code text,
    p_grade text default null,
    p_strand text default null,
    p_section text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_normalized text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Z0-9]', '', 'g'));
    v_invite_id  uuid;
begin
    if p_user_id is null then
        raise exception using errcode = 'P0001', message = 'Could not attach the student code to this account.';
    end if;
    if v_normalized !~ '^STU[0-9A-F]{24}$' then
        raise exception using errcode = 'P0001', message = 'Student registration is closed. Enter a valid Student Invite / Class Code.';
    end if;

    update public.student_invites i
    set use_count = i.use_count + 1
    where i.code_hash = encode(sha256(convert_to(v_normalized, 'UTF8')), 'hex')
      and i.revoked_at is null
      and i.expires_at > now()
      and i.use_count < i.max_uses
      and (i.grade is null or upper(trim(i.grade)) = upper(trim(coalesce(p_grade, ''))))
      and (i.strand is null or upper(trim(i.strand)) = upper(trim(coalesce(p_strand, ''))))
      and (i.section is null or upper(trim(i.section)) = upper(trim(coalesce(p_section, ''))))
    returning i.id into v_invite_id;

    if v_invite_id is null then
        raise exception using errcode = 'P0001',
            message = 'Student registration is closed. The code is invalid, expired, revoked, exhausted, or for another class.';
    end if;

    insert into public.student_invite_uses (invite_id, user_id)
    values (v_invite_id, p_user_id);
end;
$$;

-- 9) Independent signup trigger: enforce the student-only window ---------
-- This stays separate from handle_new_user(), so re-running the older
-- teacher_invites.sql cannot silently remove the student registration gate.
create or replace function public.enforce_student_registration_window()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    meta_role           text := coalesce(new.raw_user_meta_data ->> 'role', 'student');
    v_registration_open boolean;
begin
    if meta_role not in ('teacher', 'parent') then
        select s.registration_open
        into v_registration_open
        from public.student_registration_settings s
        where s.id = true
        for share;

        if not coalesce(v_registration_open, true) then
            perform public.consume_student_invite(
                new.id,
                new.raw_user_meta_data ->> 'student_invite_code',
                new.raw_user_meta_data ->> 'grade',
                new.raw_user_meta_data ->> 'strand',
                new.raw_user_meta_data ->> 'section'
            );
        end if;
    end if;

    return new;
end;
$$;

drop trigger if exists enforce_student_registration_window on auth.users;
create trigger enforce_student_registration_window
    after insert on auth.users
    for each row execute function public.enforce_student_registration_window();

-- 10) Function permissions -----------------------------------------------
revoke all on function public.student_registration_status() from public;
revoke all on function public.set_student_registration_open(boolean) from public, anon, authenticated;
revoke all on function public.generate_student_invite(integer, integer, text, text, text) from public, anon, authenticated;
revoke all on function public.admin_student_invites() from public, anon, authenticated;
revoke all on function public.revoke_student_invite(uuid) from public, anon, authenticated;
revoke all on function public.check_student_invite(text, text, text, text) from public;
revoke all on function public.consume_student_invite(uuid, text, text, text, text) from public, anon, authenticated;
revoke all on function public.enforce_student_registration_window() from public, anon, authenticated;

grant execute on function public.student_registration_status() to anon, authenticated;
grant execute on function public.set_student_registration_open(boolean) to authenticated;
grant execute on function public.generate_student_invite(integer, integer, text, text, text) to authenticated;
grant execute on function public.admin_student_invites() to authenticated;
grant execute on function public.revoke_student_invite(uuid) to authenticated;
grant execute on function public.check_student_invite(text, text, text, text) to anon, authenticated;

notify pgrst, 'reload schema';

commit;

-- Quick check
select
    (select count(*) from information_schema.tables
      where table_schema = 'public'
        and table_name in ('student_registration_settings', 'student_invites', 'student_invite_uses')) as student_registration_tables,
    (select registration_open from public.student_registration_settings where id = true) as student_registration_open,
    (select count(*) from public.student_invites) as student_codes;

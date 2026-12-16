-- =========================================================
-- Server-side upload safety guard
-- Run in Supabase SQL Editor after safety_admin.sql.
-- Safe to run more than once.
--
-- Why: the upload safety check runs in the browser. A student who
-- calls the Supabase API directly can skip it, and the bad work then
-- shows to other users. This trigger rejects the most obvious bad
-- words on the server, before the row is saved.
--
-- Updates that do not change the content (like an admin Restore or a
-- visibility change) still work.
-- =========================================================

begin;

create or replace function public.upload_text_is_blocked(p_text text)
returns boolean
language sql
immutable
as $$
    select coalesce(p_text, '') ~* (
        '\m(' ||
        'fuck|fucking|fucker|motherfucker|shit|bullshit|bitch|bitches|asshole|bastard|' ||
        'dick|cock|pussy|cunt|whore|slut|porn|porno|pornhub|xvideos|xnxx|hentai|nudes|' ||
        'nigga|nigger|faggot|retard|rape|raped|rapist|crap|crappy|piss|pissed|prick|' ||
        'dumbass|dipshit|twat|tosser|arse|arsehole|bugger|damn|damned|' ||
        'screw\s+you|suck\s+my|go\s+to\s+hell|son\s+of\s+a\s+bitch|shut\s+your\s+mouth|shut\s+up|' ||
        'putangina|putang\s*ina|putanginamo|putang\s*inamo|tangina|tanginamo|tang\s*ina|' ||
        'taena|tangena|putaena|potaena|gago|gaga|gagong|bobo|bobong|' ||
        'tanga|tangang|tangahan|tarantado|ulol|kupal|pakyu|pakyo|punyeta|bwisit|buset|bweset|' ||
        'tarantada|lintek|peste\s+ka|hayop\s*ka|patay\s*kita|shet|syet|shat|hudas|' ||
        'siraulo|sira\s+ulo|topak|abnoy|bopols|bogok|bengag|yawa|giatay|bogo|buang|boang'
        || ')\M'
    );
$$;

create or replace function public.enforce_project_upload_safety()
returns trigger
language plpgsql
as $$
declare
    v_new text;
    v_old text;
begin
    v_new := concat_ws(' ',
        to_jsonb(NEW) ->> 'title',
        to_jsonb(NEW) ->> 'description',
        to_jsonb(NEW) ->> 'group_title',
        to_jsonb(NEW) ->> 'file_name',
        to_jsonb(NEW) ->> 'live_url',
        to_jsonb(NEW) ->> 'teams_url',
        to_jsonb(NEW) ->> 'tags',
        to_jsonb(NEW) ->> 'skills',
        to_jsonb(NEW) ->> 'reflection'
    );

    if TG_OP = 'UPDATE' then
        v_old := concat_ws(' ',
            to_jsonb(OLD) ->> 'title',
            to_jsonb(OLD) ->> 'description',
            to_jsonb(OLD) ->> 'group_title',
            to_jsonb(OLD) ->> 'file_name',
            to_jsonb(OLD) ->> 'live_url',
            to_jsonb(OLD) ->> 'teams_url',
            to_jsonb(OLD) ->> 'tags',
            to_jsonb(OLD) ->> 'skills',
            to_jsonb(OLD) ->> 'reflection'
        );
        if v_new is not distinct from v_old then
            return NEW;
        end if;
    end if;

    if public.upload_text_is_blocked(v_new) then
        raise exception using
            errcode = '23514',
            message = 'This upload contains words that are not allowed on the school portfolio. Remove them and try again.';
    end if;

    if public.description_is_non_academic(to_jsonb(NEW) ->> 'description') then
        raise exception using
            errcode = '23514',
            message = 'Please write a description about your school project. Personal, romantic, gaming, or gossip text is not allowed.';
    end if;

    return NEW;
end;
$$;

create or replace function public.description_is_non_academic(p_text text)
returns boolean
language sql
immutable
as $$
    with clean as (
        select lower(btrim(coalesce(p_text, ''))) as body
    )
    select
        body ~* ('\m(' ||
            'chismis|tsismis|gossip|gossiping|kilig|landi|landihan|flirt|flirting|selfie|selfies|ootd|' ||
            'outfit\s+of\s+the\s+day|mobile\s+legends|mlbb|valorant|dota|roblox|tiktok|codm|' ||
            'call\s+of\s+duty|genshin|my\s+crush|my\s+ex|my\s+bf|my\s+gf|my\s+boyfriend|my\s+girlfriend|' ||
            'crush\s+ko|crush\s+niya|jowa\s+ko|jowa\s+niya|ex\s+ko|boyfriend\s+ko|girlfriend\s+ko|' ||
            'barkada|inuman|gimik|gimmick|birthday\s+ko|random\s+na\s+litrato|wala\s+akong\s+maisip' ||
            ')\M')
        or body in ('test', 'testing', 'sample', 'lol', 'haha', 'hehe', 'luh', 'wew', 'hays', 'sus',
                    'eme', 'char', 'charot', 'keme', 'mema', 'prank', 'joke', 'kalokohan', 'asdf',
                    'qwer', 'idk', 'ewan', 'basta', 'wala', 'wala lang', 'ano', 'pic', 'photo', 'picture',
                    'selfie', 'upload', 'project', 'work', 'untitled', 'none')
    from clean;
$$;

create or replace function public.enforce_featured_upload_safety()
returns trigger
language plpgsql
as $$
begin
    if TG_OP = 'UPDATE' and coalesce(NEW.caption, '') is not distinct from coalesce(OLD.caption, '') then
        return NEW;
    end if;

    if public.upload_text_is_blocked(NEW.caption) then
        raise exception using
            errcode = '23514',
            message = 'This upload contains words that are not allowed on the school portfolio. Remove them and try again.';
    end if;

    return NEW;
end;
$$;

drop trigger if exists projects_upload_safety_guard on public.projects;
create trigger projects_upload_safety_guard
    before insert or update on public.projects
    for each row execute function public.enforce_project_upload_safety();

drop trigger if exists featured_upload_safety_guard on public.featured;
create trigger featured_upload_safety_guard
    before insert or update on public.featured
    for each row execute function public.enforce_featured_upload_safety();

commit;

-- Quick check: both guards should show 1.
select
    (select count(*) from pg_trigger
      where tgrelid = 'public.projects'::regclass
        and tgname = 'projects_upload_safety_guard') as project_guard,
    (select count(*) from pg_trigger
      where tgrelid = 'public.featured'::regclass
        and tgname = 'featured_upload_safety_guard') as featured_guard;

-- Medium-Severity Security Hardening Migration
-- Run once in the Supabase SQL Editor for the project used by this app.
--
-- Covers:
-- 1. Scoped teammate search RPC `public.search_project_users(text)` (prevents global user enumeration
--    and escapes ILIKE wildcards server-side).
-- 2. Join-code brute-force rate limiting (`public.project_join_attempts` + hardened `join_project(text)`).
-- 3. Maintainer-only `public.rotate_project_join_code(bigint)` generating 10-character random codes.
-- 4. 25 MB upload size cap on the `project-files` Storage bucket.

create extension if not exists pgcrypto;

-- 1. Scoped teammate search (only active users sharing a project with auth.uid(), plus self)
create or replace function public.search_project_users(p_search_term text)
returns table (
    id uuid,
    name text,
    avatar_url text,
    is_active boolean
)
language plpgsql
security definer
set search_path = public
as $$
declare
    cleaned text;
    escaped text;
begin
    if not exists (
        select 1
        from public.users caller
        where caller.id = auth.uid()
          and caller.is_active = true
    ) then
        return;
    end if;

    cleaned := trim(coalesce(p_search_term, ''));
    if char_length(cleaned) < 2 then
        return;
    end if;

    escaped := replace(replace(replace(cleaned, '\', '\\'), '%', '\%'), '_', '\_');

    return query
    select u.id, u.name, u.avatar_url, u.is_active
    from public.users u
    where u.is_active = true
      and u.name ilike '%' || escaped || '%' escape '\'
      and (
          u.id = auth.uid()
          or exists (
              select 1
              from public.project_members my_pm
              join public.project_members other_pm
                on other_pm.project_id = my_pm.project_id
              where my_pm.user_id = auth.uid()
                and other_pm.user_id = u.id
          )
      )
    order by u.name asc
    limit 20;
end;
$$;

revoke all on function public.search_project_users(text) from public;
grant execute on function public.search_project_users(text) to authenticated;

-- 2. Join-code attempt tracking table (RLS enabled, no direct client access)
create table if not exists public.project_join_attempts (
    id bigint generated always as identity primary key,
    user_id uuid not null,
    attempted_at timestamptz not null default now(),
    succeeded boolean not null default false
);

create index if not exists idx_project_join_attempts_user_time
    on public.project_join_attempts (user_id, attempted_at desc);

alter table public.project_join_attempts enable row level security;

-- Rate-limited join_project RPC (max 5 failed attempts per 15 minutes per user)
create or replace function public.join_project(code text)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
    normalized_code text;
    recent_failures integer;
    target_project_id bigint;
begin
    if not exists (
        select 1
        from public.users u
        where u.id = auth.uid()
          and u.is_active = true
    ) then
        raise exception 'Your account is deactivated';
    end if;

    select count(*)
    into recent_failures
    from public.project_join_attempts a
    where a.user_id = auth.uid()
      and a.succeeded = false
      and a.attempted_at > now() - interval '15 minutes';

    if recent_failures >= 5 then
        raise exception 'Too many failed join attempts. Please wait 15 minutes and try again.';
    end if;

    normalized_code := upper(trim(coalesce(code, '')));

    select p.id
    into target_project_id
    from public.projects p
    where upper(p.join_code) = normalized_code;

    if target_project_id is null then
        insert into public.project_join_attempts (user_id, succeeded)
        values (auth.uid(), false);
        raise exception 'No project found with that code';
    end if;

    insert into public.project_members (project_id, user_id, role)
    values (target_project_id, auth.uid(), 'contributor');

    insert into public.project_join_attempts (user_id, succeeded)
    values (auth.uid(), true);

    return target_project_id;
end;
$$;

revoke all on function public.join_project(text) from public;
grant execute on function public.join_project(text) to authenticated;

-- 3. Maintainer-only RPC to rotate a project's join code to a 10-character random code
create or replace function public.rotate_project_join_code(p_project_id bigint)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
    alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    raw_bytes bytea;
    new_code text := '';
    i integer;
    caller_role text;
begin
    if not exists (
        select 1
        from public.users u
        where u.id = auth.uid()
          and u.is_active = true
    ) then
        raise exception 'Your account is deactivated';
    end if;

    select pm.role::text
    into caller_role
    from public.project_members pm
    where pm.project_id = p_project_id
      and pm.user_id = auth.uid();

    if caller_role is distinct from 'maintainer' then
        raise exception 'Only a project maintainer can rotate the join code';
    end if;

    raw_bytes := extensions.gen_random_bytes(10);
    for i in 0..9 loop
        new_code := new_code || substr(alphabet, (get_byte(raw_bytes, i) % length(alphabet)) + 1, 1);
    end loop;

    update public.projects
    set join_code = new_code
    where id = p_project_id;

    return new_code;
end;
$$;

revoke all on function public.rotate_project_join_code(bigint) from public;
grant execute on function public.rotate_project_join_code(bigint) to authenticated;

-- 4. Enforce 25 MB max file size on `project-files` bucket
update storage.buckets
set file_size_limit = 26214400
where id = 'project-files';

notify pgrst, 'reload schema';

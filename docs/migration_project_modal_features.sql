-- Project Modal Features Migration (Pre-Join Preview, Co-Maintainer Roles, Join Lock)
-- Run once in the Supabase SQL Editor for the project used by this app.
--
-- Covers:
-- 1. `projects.joins_locked` column + maintainer-only `set_project_joins_locked(bigint, boolean)` RPC.
-- 2. Rate-limited `preview_project_by_code(text)` RPC returning safe public-to-inviter metadata only
--    (project name, description, maintainer name, member count, joins_locked, already_member).
-- 3. Updated `join_project(text)` enforcing `joins_locked = false` alongside rate limiting and `is_active`.
-- 4. Maintainer-only `set_project_member_role(bigint, uuid, text)` supporting co-maintainer promotion
--    and safe demotion (blocks demoting the last maintainer).
-- 5. Safe `leave_project(bigint)` preventing the sole maintainer from stranding contributors.

-- 1. Add joins_locked toggle to projects (safe if re-run)
alter table public.projects
    add column if not exists joins_locked boolean not null default false;

-- Ensure authenticated members can read joins_locked even if projects.join_code SELECT was revoked
grant select (id, name, description, created_by, created_at, joins_locked) on table public.projects to authenticated;

create or replace function public.set_project_joins_locked(
    p_project_id bigint,
    p_locked boolean
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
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
        raise exception 'Only a project maintainer can pause or reopen new joins';
    end if;

    update public.projects
    set joins_locked = coalesce(p_locked, false)
    where id = p_project_id;

    return coalesce(p_locked, false);
end;
$$;

revoke all on function public.set_project_joins_locked(bigint, boolean) from public;
grant execute on function public.set_project_joins_locked(bigint, boolean) to authenticated;

-- 2. Ensure rate-limit table exists (compatible if medium hardening migration was not run yet)
create table if not exists public.project_join_attempts (
    id bigint generated always as identity primary key,
    user_id uuid not null,
    attempted_at timestamptz not null default now(),
    succeeded boolean not null default false
);

create index if not exists idx_project_join_attempts_user_time
    on public.project_join_attempts (user_id, attempted_at desc);

alter table public.project_join_attempts enable row level security;

-- Rate-limited pre-join preview RPC (exposes zero files, posts, messages, or member lists)
create or replace function public.preview_project_by_code(p_code text)
returns table (
    id bigint,
    name text,
    description text,
    maintainer_name text,
    member_count bigint,
    joins_locked boolean,
    already_member boolean
)
language plpgsql
security definer
set search_path = public
as $$
declare
    normalized_code text;
    recent_failures integer;
    target_project record;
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

    normalized_code := upper(trim(coalesce(p_code, '')));

    select p.id, p.name, p.description, p.joins_locked, p.created_by
    into target_project
    from public.projects p
    where upper(p.join_code) = normalized_code;

    if target_project.id is null then
        insert into public.project_join_attempts (user_id, succeeded)
        values (auth.uid(), false);
        raise exception 'No project found with that code';
    end if;

    return query
    select
        target_project.id,
        target_project.name,
        target_project.description,
        (
            select u.name
            from public.users u
            where u.id = target_project.created_by
            limit 1
        ) as maintainer_name,
        (
            select count(*)
            from public.project_members pm
            where pm.project_id = target_project.id
        ) as member_count,
        coalesce(target_project.joins_locked, false) as joins_locked,
        exists (
            select 1
            from public.project_members pm
            where pm.project_id = target_project.id
              and pm.user_id = auth.uid()
        ) as already_member;
end;
$$;

revoke all on function public.preview_project_by_code(text) from public;
grant execute on function public.preview_project_by_code(text) to authenticated;

-- 3. Updated join_project RPC honoring joins_locked + rate limit + is_active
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
    target_locked boolean;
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

    select p.id, coalesce(p.joins_locked, false)
    into target_project_id, target_locked
    from public.projects p
    where upper(p.join_code) = normalized_code;

    if target_project_id is null then
        insert into public.project_join_attempts (user_id, succeeded)
        values (auth.uid(), false);
        raise exception 'No project found with that code';
    end if;

    if target_locked then
        raise exception 'This project is currently locked and not accepting new members';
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

-- 4. Co-maintainer promotion & safe demotion RPC
create or replace function public.set_project_member_role(
    p_project_id bigint,
    p_user_id uuid,
    p_role text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    caller_role text;
    target_role text;
    maintainer_count integer;
begin
    if not exists (
        select 1
        from public.users u
        where u.id = auth.uid()
          and u.is_active = true
    ) then
        raise exception 'Your account is deactivated';
    end if;

    if p_role not in ('maintainer', 'contributor') then
        raise exception 'Invalid role';
    end if;

    if p_user_id = auth.uid() then
        raise exception 'You cannot change your own role';
    end if;

    select pm.role::text
    into caller_role
    from public.project_members pm
    where pm.project_id = p_project_id
      and pm.user_id = auth.uid();

    if caller_role is distinct from 'maintainer' then
        raise exception 'Only a project maintainer can change member roles';
    end if;

    select pm.role::text
    into target_role
    from public.project_members pm
    where pm.project_id = p_project_id
      and pm.user_id = p_user_id;

    if target_role is null then
        raise exception 'That user is not a member of this project';
    end if;

    if target_role = 'maintainer' and p_role = 'contributor' then
        select count(*)
        into maintainer_count
        from public.project_members pm
        where pm.project_id = p_project_id
          and pm.role::text = 'maintainer';

        if maintainer_count <= 1 then
            raise exception 'A project must always have at least one maintainer';
        end if;
    end if;

    update public.project_members
    set role = p_role
    where project_id = p_project_id
      and user_id = p_user_id;
end;
$$;

revoke all on function public.set_project_member_role(bigint, uuid, text) from public;
grant execute on function public.set_project_member_role(bigint, uuid, text) to authenticated;

-- 5. Guard leave_project so the sole maintainer cannot strand other members
create or replace function public.leave_project(p_project_id bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    caller_role text;
    maintainer_count integer;
    total_members integer;
begin
    select pm.role::text
    into caller_role
    from public.project_members pm
    where pm.project_id = p_project_id
      and pm.user_id = auth.uid();

    if caller_role is null then
        raise exception 'You are not a member of this project';
    end if;

    if caller_role = 'maintainer' then
        select
            count(*) filter (where pm.role::text = 'maintainer'),
            count(*)
        into maintainer_count, total_members
        from public.project_members pm
        where pm.project_id = p_project_id;

        if maintainer_count <= 1 and total_members > 1 then
            raise exception 'Promote another member to maintainer before leaving this project';
        end if;
    end if;

    delete from public.project_members
    where project_id = p_project_id
      and user_id = auth.uid();
end;
$$;

revoke all on function public.leave_project(bigint) from public;
grant execute on function public.leave_project(bigint) to authenticated;

notify pgrst, 'reload schema';

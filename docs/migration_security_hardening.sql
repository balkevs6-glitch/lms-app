-- Security Hardening Migration (High-Severity Server-Side Controls)
-- Run once in the Supabase SQL Editor for the project used by this app.
--
-- Covers:
-- 1. Helper `public.is_active_user()` to enforce `users.is_active = true` across RPCs & RLS.
-- 2. Maintainer-only `public.get_project_join_code(bigint)` RPC + revoking direct SELECT
--    on `public.projects(join_code)` so contributors cannot read join codes via REST.
-- 3. Updating `public.remove_project_member(bigint, uuid)` to block deactivated callers.
-- 4. Restricting `avatars` Storage bucket to raster MIME types (2 MB max) to prevent SVG XSS.

-- 1. Active-account helper for RPCs and RLS policies
create or replace function public.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
    select exists (
        select 1
        from public.users u
        where u.id = auth.uid()
          and u.is_active = true
    );
$$;

revoke all on function public.is_active_user() from public;
grant execute on function public.is_active_user() to authenticated;

-- 2. Maintainer-only RPC to read a project's join_code
create or replace function public.get_project_join_code(p_project_id bigint)
returns text
language sql
security definer
set search_path = public
as $$
    select p.join_code
    from public.projects p
    where p.id = p_project_id
      and public.is_active_user()
      and exists (
          select 1
          from public.project_members pm
          where pm.project_id = p_project_id
            and pm.user_id = auth.uid()
            and pm.role::text = 'maintainer'
      );
$$;

revoke all on function public.get_project_join_code(bigint) from public;
grant execute on function public.get_project_join_code(bigint) to authenticated;

-- Revoke direct SELECT on projects.join_code so contributors cannot read it from PostgREST.
-- The frontend automatically falls back to `get_project_join_code()` for maintainers.
revoke select on table public.projects from authenticated, anon;
grant select (id, name, description, created_by, created_at) on table public.projects to authenticated;

-- 3. Enforce active account on remove_project_member
create or replace function public.remove_project_member(
    p_project_id bigint,
    p_user_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    caller_role text;
    target_role text;
begin
    if not public.is_active_user() then
        raise exception 'Your account is deactivated';
    end if;

    select pm.role::text
    into caller_role
    from public.project_members pm
    where pm.project_id = p_project_id
      and pm.user_id = auth.uid();

    if caller_role is distinct from 'maintainer' then
        raise exception 'Only a project maintainer can remove members';
    end if;

    if p_user_id = auth.uid() then
        raise exception 'You cannot remove yourself from this project';
    end if;

    select pm.role::text
    into target_role
    from public.project_members pm
    where pm.project_id = p_project_id
      and pm.user_id = p_user_id;

    if target_role is null then
        raise exception 'That user is not a member of this project';
    end if;

    if target_role <> 'contributor' then
        raise exception 'Only contributors can be removed';
    end if;

    delete from public.project_members
    where project_id = p_project_id
      and user_id = p_user_id;
end;
$$;

revoke all on function public.remove_project_member(bigint, uuid) from public;
grant execute on function public.remove_project_member(bigint, uuid) to authenticated;

-- 4. Lock down `avatars` bucket to raster images only (blocks SVG Stored XSS server-side)
update storage.buckets
set
    file_size_limit = 2097152,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/gif']
where id = 'avatars';

notify pgrst, 'reload schema';

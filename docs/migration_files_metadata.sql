-- Project File Metadata & Uploader Attribution Migration
-- Run once in the Supabase SQL Editor for the project used by this app.
--
-- Covers:
-- 1. `public.project_file_meta` table storing uploader attribution (`uploaded_by`) and optional
--    short version/context notes (`note`) keyed by `(project_id, file_path)`.
-- 2. Strict RLS policies ensuring only active project members (`users.is_active = true` and
--    membership in `project_members`) can read/add metadata, and only maintainers or the uploader
--    can edit notes / maintainers can delete entries.

create table if not exists public.project_file_meta (
    id bigint generated always as identity primary key,
    project_id bigint not null references public.projects(id) on delete cascade,
    file_path text not null,
    uploaded_by uuid references public.users(id) on delete set null,
    note text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint project_file_meta_note_len check (note is null or char_length(note) <= 200),
    constraint project_file_meta_unique_path unique (project_id, file_path)
);

create index if not exists idx_project_file_meta_project
    on public.project_file_meta (project_id);

alter table public.project_file_meta enable row level security;

drop policy if exists "project_file_meta_select_member" on public.project_file_meta;
create policy "project_file_meta_select_member"
on public.project_file_meta
for select
to authenticated
using (
    exists (
        select 1
        from public.users u
        where u.id = auth.uid()
          and u.is_active = true
    )
    and exists (
        select 1
        from public.project_members pm
        where pm.project_id = project_file_meta.project_id
          and pm.user_id = auth.uid()
    )
);

drop policy if exists "project_file_meta_insert_member" on public.project_file_meta;
create policy "project_file_meta_insert_member"
on public.project_file_meta
for insert
to authenticated
with check (
    uploaded_by = auth.uid()
    and exists (
        select 1
        from public.users u
        where u.id = auth.uid()
          and u.is_active = true
    )
    and exists (
        select 1
        from public.project_members pm
        where pm.project_id = project_file_meta.project_id
          and pm.user_id = auth.uid()
    )
);

drop policy if exists "project_file_meta_update_owner_or_maintainer" on public.project_file_meta;
create policy "project_file_meta_update_owner_or_maintainer"
on public.project_file_meta
for update
to authenticated
using (
    exists (
        select 1
        from public.users u
        where u.id = auth.uid()
          and u.is_active = true
    )
    and (
        uploaded_by = auth.uid()
        or exists (
            select 1
            from public.project_members pm
            where pm.project_id = project_file_meta.project_id
              and pm.user_id = auth.uid()
              and pm.role::text = 'maintainer'
        )
    )
)
with check (
    exists (
        select 1
        from public.users u
        where u.id = auth.uid()
          and u.is_active = true
    )
    and exists (
        select 1
        from public.project_members pm
        where pm.project_id = project_file_meta.project_id
          and pm.user_id = auth.uid()
    )
);

drop policy if exists "project_file_meta_delete_maintainer" on public.project_file_meta;
create policy "project_file_meta_delete_maintainer"
on public.project_file_meta
for delete
to authenticated
using (
    exists (
        select 1
        from public.users u
        where u.id = auth.uid()
          and u.is_active = true
    )
    and exists (
        select 1
        from public.project_members pm
        where pm.project_id = project_file_meta.project_id
          and pm.user_id = auth.uid()
          and pm.role::text = 'maintainer'
    )
);

notify pgrst, 'reload schema';

-- ============================================================================
-- 007_org_structure_and_barcodes.sql
-- Item barcodes for POS scanning, plus company-defined roles and departments
-- with the job title / department recorded on each profile.
-- ============================================================================

begin;

-- 1. Barcodes on items -------------------------------------------------------

alter table public.items add column if not exists barcode text;

create unique index if not exists items_org_barcode_unique
  on public.items (organization_id, barcode)
  where barcode is not null and barcode <> '';

-- 2. Company-defined roles and departments -----------------------------------

create table if not exists public.org_options (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  kind            text not null check (kind in ('role', 'department')),
  name            text not null,
  -- Access level a role grants. Departments leave this null.
  access_level    text check (access_level in ('manager', 'admin', 'pos_attendant')),
  created_at      timestamptz not null default now(),
  constraint org_options_role_access check (
    (kind = 'role' and access_level is not null) or
    (kind = 'department' and access_level is null)
  )
);

create unique index if not exists org_options_name_unique
  on public.org_options (organization_id, kind, lower(name));

alter table public.org_options enable row level security;

drop policy if exists org_options_select_org on public.org_options;
create policy org_options_select_org on public.org_options
  for select to authenticated
  using (organization_id = public.current_org_id());

drop policy if exists org_options_insert_managers on public.org_options;
create policy org_options_insert_managers on public.org_options
  for insert to authenticated
  with check (
    organization_id = public.current_org_id()
    and public.current_user_role() in ('manager', 'admin')
  );

drop policy if exists org_options_delete_managers on public.org_options;
create policy org_options_delete_managers on public.org_options
  for delete to authenticated
  using (
    organization_id = public.current_org_id()
    and public.current_user_role() in ('manager', 'admin')
  );

-- 3. Job title and department on profiles ------------------------------------

alter table public.profiles add column if not exists job_title text;
alter table public.profiles add column if not exists department text;

-- 4. Seed defaults for every existing organization ---------------------------
-- Roles carry the app permission level; departments are labels only.

insert into public.org_options (organization_id, kind, name, access_level)
select o.id, 'role', v.name, v.access_level
from public.organizations o
cross join (values
  ('Manager', 'manager'),
  ('Admin', 'admin'),
  ('POS Attendant', 'pos_attendant'),
  ('Receptionist', 'pos_attendant')
) as v(name, access_level)
on conflict do nothing;

insert into public.org_options (organization_id, kind, name)
select o.id, 'department', v.name
from public.organizations o
cross join (values ('Gym'), ('Bar'), ('Restaurant'), ('Saloon'), ('General')) as v(name)
on conflict do nothing;

commit;

-- Verification:
--   select organization_id, kind, name, access_level from public.org_options order by 1, 2, 3;
--   select name, barcode from public.items where barcode is not null;

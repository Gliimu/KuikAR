-- ============================================================================
-- 005_org_branding_and_code.sql
-- 4-digit business code + branding fields used by Settings.
--
-- Every business gets a unique 4-digit code at signup. The code works as the
-- business identifier at login (and as the displayed name until the owner
-- enters a business name). Branding columns are editable by the tenant's
-- manager/admin; plan and status stay platform-controlled.
-- ============================================================================

begin;

alter table public.organizations add column if not exists code text;
alter table public.organizations add column if not exists layout text not null default 'classic';
alter table public.organizations add column if not exists receipt_design text not null default 'classic';
alter table public.organizations add column if not exists address text;
alter table public.organizations add column if not exists phone text;
alter table public.organizations alter column name drop not null;

-- Assign a random unused 4-digit code to every existing organization.
do $$
declare
  org record;
  candidate text;
begin
  for org in select id from public.organizations where code is null loop
    loop
      candidate := lpad((1000 + floor(random() * 9000))::int::text, 4, '0');
      exit when not exists (select 1 from public.organizations where code = candidate);
    end loop;
    update public.organizations set code = candidate where id = org.id;
  end loop;
end $$;

alter table public.organizations alter column code set not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'organizations_code_key' and conrelid = 'public.organizations'::regclass
  ) then
    alter table public.organizations add constraint organizations_code_key unique (code);
  end if;
end $$;

-- Keep the live KuikAR tenant's receipt details intact now that receipts are
-- rendered from the organization row instead of hardcoded text.
update public.organizations
set address = coalesce(address, 'Maitama 2, Berger Quarry Road, Mpape, Abuja'),
    phone   = coalesce(phone, '+2349 06155 5082')
where slug = 'kuikar';

grant update (name, app_name, logo_url, primary_color, layout, receipt_design, address, phone)
  on public.organizations to authenticated;

commit;

-- Verification:
--   select slug, code, name, app_name, primary_color, layout, receipt_design
--   from public.organizations order by created_at;
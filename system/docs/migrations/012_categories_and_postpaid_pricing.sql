-- ============================================================================
-- 012_categories_and_postpaid_pricing.sql
-- Item categories become company-defined (like roles and departments), and the
-- platform gains a separate add-on price now that billing is post-paid.
-- Run any time; safe before the new backend is deployed.
-- ============================================================================

begin;

-- 1. org_options accepts a third kind: item categories -----------------------
-- Migration 007 wrote the kind check inline, so its name is generated. Drop every
-- check that mentions kind, then restate both rules.

do $$
declare
  r record;
begin
  for r in
    select conname from pg_constraint
    where conrelid = 'public.org_options'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) like '%kind%'
  loop
    execute format('alter table public.org_options drop constraint %I', r.conname);
  end loop;
end $$;

alter table public.org_options
  add constraint org_options_kind_check
  check (kind in ('role', 'department', 'category'));

alter table public.org_options drop constraint if exists org_options_role_access;
alter table public.org_options
  add constraint org_options_role_access check (
    (kind = 'role' and access_level is not null) or
    (kind in ('department', 'category') and access_level is null)
  );

-- 2. Seed the categories the app used to hardcode ----------------------------
-- Names stay lowercase because existing items rows already store them that way.

insert into public.org_options (organization_id, kind, name)
select o.id, 'category', v.name
from public.organizations o
cross join (values ('food'), ('drinks'), ('services')) as v(name)
on conflict do nothing;

-- 3. Post-paid pricing: basic features vs add-ons ---------------------------
-- Basic (workspace) features keep price_per_feature_member; add-ons now price
-- lower through price_per_addon_member.

alter table public.platform_settings
  add column if not exists price_per_addon_member int not null default 500;

update public.platform_settings
  set price_per_feature_member = 1000,
      price_per_addon_member = 500,
      min_monthly = 5000
  where id = 1;

-- 4. The support page is now a note card under the chat ----------------------
-- Only fills a page that was never written, so hand-edited contact details
-- (email / WhatsApp / phone) already in the live row survive.

update public.platform_pages
  set title = 'Support hours',
      content = 'Response time: within 24 hours.' || chr(10) ||
                'Support hours: Monday - Friday, 9am - 6pm WAT.'
  where slug = 'support'
    and coalesce(trim(content), '') = '';

commit;

-- Verification:
--   select organization_id, kind, name from public.org_options where kind = 'category' order by 1, 3;
--   select price_per_feature_member, price_per_addon_member, min_monthly from public.platform_settings;
--   select slug, title, content from public.platform_pages where slug = 'support';

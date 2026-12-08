-- ============================================================================
-- 006_platform_control_and_features.sql
-- Feature selection per organization, configurable platform pricing,
-- admin-written pages, platform -> manager messages, profile pictures,
-- and a per-tenant button color.
-- ============================================================================

begin;

-- 1. Organization features + button color ------------------------------------

alter table public.organizations add column if not exists enabled_features text[] not null
  default array['analytics', 'pos', 'inventory', 'management', 'forum'];
alter table public.organizations add column if not exists button_color text not null default '#b8860b';

-- 2. Profile pictures --------------------------------------------------------

alter table public.profiles add column if not exists avatar_url text;

-- 3. Platform settings (single row, edited by platform admins only) ----------

create table if not exists public.platform_settings (
  id                         int primary key default 1 check (id = 1),
  price_per_feature_member  int not null default 1000,
  min_monthly               int not null default 5000,
  trial_days                int not null default 3,
  updated_at                timestamptz not null default now()
);

insert into public.platform_settings (id) values (1) on conflict (id) do nothing;
alter table public.platform_settings enable row level security;
-- No policies: readable/writable only through the backend (service role).

-- 4. Public pages edited in the admin console --------------------------------

create table if not exists public.platform_pages (
  slug       text primary key,
  title      text not null,
  content    text not null default '',
  updated_at timestamptz not null default now()
);

insert into public.platform_pages (slug, title, content) values
('terms', 'Terms of Usage', $t$1. Acceptance of Terms
By accessing and using KuikAR, you accept and agree to be bound by these Terms of Usage. If you do not agree, please do not use our services.

2. Subscription and Billing
KuikAR charges a monthly fee based on the number of enabled features multiplied by the number of members in your business. The minimum monthly fee is set by KuikAR and shown on the Usage page. A free trial is provided for new businesses; when it ends, access is restricted until a subscription is purchased.

3. Payment
All payments are processed securely through Paystack. Subscription fees are non-refundable once paid, and your subscription activates immediately after successful payment.

4. User Responsibilities
You are responsible for maintaining the confidentiality of login credentials and for the activity of your team. Do not share accounts with unauthorized users or use the service for unlawful activities.

5. Data Security
We store data with Supabase using encrypted connections. We are not liable for breaches caused by weak passwords or shared credentials.

6. Service Availability
We strive for high uptime but are not liable for interruptions caused by factors beyond our control.

7. Termination
We may suspend or terminate accounts that violate these terms. Data may be deleted on termination.

8. Contact
For questions about these terms, contact support.$t$),
('privacy', 'Privacy Policy', $p$What we collect
We store your business name, staff names and usernames, product data, sales records, and (optionally) profile pictures.

How we use it
Your data is used only to run the KuikAR point-of-sale, analytics, and team features for your business. We do not sell your data.

Where it lives
Data is stored in Supabase (Postgres and storage) with row-level isolation so each business only sees its own records. Payments are processed by Paystack; we never store card details.

Your choices
Managers can edit or delete business data from inside the app, or ask support to delete the account.

Contact
Questions about privacy: support@pos.kuikar.com.$p$),
('support', 'Contact Support', $s$We are here to help.

Email: support@pos.kuikar.com
WhatsApp: +234 800 000 0000
Phone: +234 800 000 0000

Response time: within 24 hours.
Support hours: Monday - Friday, 9am - 6pm WAT.$s$),
('blog', 'Blog', 'News and product updates from KuikAR are coming soon.'),
('training', 'Training', 'Step-by-step training guides for your team are coming soon.')
on conflict (slug) do nothing;

alter table public.platform_pages enable row level security;

drop policy if exists platform_pages_read on public.platform_pages;
create policy platform_pages_read on public.platform_pages
  for select to anon, authenticated
  using (true);

-- 5. Platform -> manager messages --------------------------------------------

create table if not exists public.platform_messages (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  body            text not null,
  created_at      timestamptz not null default now(),
  read_at         timestamptz
);

alter table public.platform_messages enable row level security;

drop policy if exists platform_messages_select_org on public.platform_messages;
create policy platform_messages_select_org on public.platform_messages
  for select to authenticated
  using (organization_id = public.current_org_id());

drop policy if exists platform_messages_update_org on public.platform_messages;
create policy platform_messages_update_org on public.platform_messages
  for update to authenticated
  using (organization_id = public.current_org_id())
  with check (organization_id = public.current_org_id());

-- 6. Let managers edit the new branding/feature columns ----------------------

grant update (button_color, enabled_features) on public.organizations to authenticated;

commit;

-- Verification:
--   select slug, code, enabled_features, button_color from public.organizations;
--   select * from public.platform_settings;
--   select slug, title from public.platform_pages;
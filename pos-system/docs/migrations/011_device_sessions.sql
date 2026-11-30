-- 011: Port add-on — devices signed in by scanning a code from the Port page.
--
-- Each row is one phone/tablet that connected with a scan-to-connect code.
-- Managers can change expires_at or set ended_at so the phone is signed out
-- on its next navigation.

begin;

create table if not exists public.device_sessions (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  profile_id      uuid not null references public.profiles(id) on delete cascade,
  device_label    text,
  scanned_at      timestamptz not null default now(),
  expires_at      timestamptz,
  ended_at        timestamptz
);

create index if not exists device_sessions_org_scanned_idx
  on public.device_sessions (organization_id, scanned_at desc);

alter table public.device_sessions enable row level security;

drop policy if exists device_sessions_select_org on public.device_sessions;
create policy device_sessions_select_org on public.device_sessions
  for select to authenticated
  using (organization_id = public.current_org_id());

drop policy if exists device_sessions_insert_own on public.device_sessions;
create policy device_sessions_insert_own on public.device_sessions
  for insert to authenticated
  with check (organization_id = public.current_org_id() and profile_id = auth.uid());

drop policy if exists device_sessions_update_managers on public.device_sessions;
create policy device_sessions_update_managers on public.device_sessions
  for update to authenticated
  using (organization_id = public.current_org_id() and public.current_user_role() in ('manager', 'admin'))
  with check (organization_id = public.current_org_id());

commit;

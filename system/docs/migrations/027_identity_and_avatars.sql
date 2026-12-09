-- ============================================================================
-- 027_identity_and_avatars.sql
--
-- Two changes the owner asked for on 2026-12-09:
--
--   1. A shop or company opens without a review queue. The board shows it at
--      once, labelled "New shop" / "New company" until its identity is checked.
--      A listing (or a vacancy) still cannot be posted until that check passes,
--      so the gate moves from "may this shop exist" to "may this shop offer
--      something to a stranger".
--   2. A kind of verified badge that is earned, not granted: the identity check
--      is a person's legal name, an ID number and a selfie, run against the
--      Nigerian ID record by a provider (Dojah — see the backend's kyc.js). The
--      ID is a NIN, a driver's licence or an international passport — never a
--      bank number. If the provider is not configured, the same submission
--      waits for a person in the console. Either way the shop itself is already
--      open.
--
-- This file also carries the account picture path and the storage policies:
-- avatars go to the existing public item_images bucket under avatars/<uid>/;
-- ID documents go to a NEW private bucket, identity_docs, which no browser can
-- read — the backend issues short-lived signed links only to staff.
--
-- `identity_checks` is deliberately a separate table with NO policies. A row on
-- marketplace_vendors is readable by anyone (the board), so an ID number there
-- would be world-readable. Nothing but the service role can read this table.
--
-- Run in the Supabase SQL Editor. Safe to re-run. Existing approved shops and
-- companies are marked verified so the two sample shops keep working: a person
-- already looked at them in the console, which is the same assurance this
-- migration automates.
-- ============================================================================

begin;

-- 1. The account picture -------------------------------------------------------

alter table public.kuikar_accounts
  add column if not exists avatar_url text
  check (avatar_url is null or char_length(avatar_url) <= 400);

comment on column public.kuikar_accounts.avatar_url is
  'Public picture in item_images/avatars/<auth uid>/. Not used for identity; the ID photo is separate and private.';

-- A person may upload a picture to their own folder only.
drop policy if exists kuikar_avatars_insert on storage.objects;
create policy kuikar_avatars_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'item_images'
    and (storage.foldername(name))[1] = 'avatars'
    and (storage.foldername(name))[2] = (select auth.uid())::text
  );

-- 2. The identity state on each seller -----------------------------------------

alter table public.marketplace_vendors
  add column if not exists identity_status text not null default 'none'
  check (identity_status in ('none', 'pending', 'verified', 'rejected'));

alter table public.job_employers
  add column if not exists identity_status text not null default 'none'
  check (identity_status in ('none', 'pending', 'verified', 'rejected'));

comment on column public.marketplace_vendors.identity_status is
  'none = never asked; pending = submitted, waiting; verified = may post listings; rejected = ask again after fixing.';
comment on column public.job_employers.identity_status is
  'Same meaning as on shops: a vacancy needs verified.';

update public.marketplace_vendors
  set identity_status = 'verified'
  where status = 'approved' and identity_status = 'none';

update public.job_employers
  set identity_status = 'verified'
  where status = 'approved' and identity_status = 'none';

-- 3. The checks themselves, invisible to every browser --------------------------

create table if not exists public.identity_checks (
  id               uuid primary key default gen_random_uuid(),
  subject_type     text not null check (subject_type in ('shop', 'company')),
  subject_id       uuid not null,
  -- auth.users.id of the person who submitted. The backend checks this caller
  -- owns the subject before writing anything.
  account_user_id  uuid not null references auth.users (id) on delete cascade,
  legal_name       text not null check (char_length(legal_name) between 3 and 120),
  id_type          text not null check (id_type in ('nin', 'dl', 'passport')),
  id_number        text not null,
  id_tail          text not null,
  document_path    text,
  selfie_path      text,
  status           text not null default 'pending'
                   check (status in ('pending', 'verified', 'rejected')),
  provider         text,
  provider_ref     text,
  provider_result  jsonb,
  note             text,
  decided_by       text,
  decided_at       timestamptz,
  created_at       timestamptz not null default now()
);

comment on table public.identity_checks is
  'Sensitive. RLS is on with no policies: only the service role reads or writes this table.';

create index if not exists identity_checks_status_idx
  on public.identity_checks (status, created_at desc);
create index if not exists identity_checks_subject_idx
  on public.identity_checks (subject_type, subject_id);

-- An earlier draft of this file accepted BVN and vNIN. A bank number is never
-- asked for now, so a copy of the file already pasted is corrected here rather
-- than in a separate migration. NOT VALID leaves any row written under the old
-- rule readable while refusing every new type outside the three ID documents.
alter table public.identity_checks
  drop constraint if exists identity_checks_id_type_check;
alter table public.identity_checks
  add constraint identity_checks_id_type_check
  check (id_type in ('nin', 'dl', 'passport')) not valid;

-- One live check per seller: a rejected one may be followed by a new submission.
create unique index if not exists identity_checks_one_live
  on public.identity_checks (subject_type, subject_id)
  where status in ('pending', 'verified');

alter table public.identity_checks enable row level security;

-- 4. Who may offer something to a stranger -------------------------------------

create or replace function public.current_market_vendor_verified()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select status = 'approved' and identity_status = 'verified'
       from public.marketplace_vendors where user_id = auth.uid()),
    false
  )
$$;

create or replace function public.current_job_employer_verified()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select status = 'approved' and identity_status = 'verified'
       from public.job_employers where user_id = auth.uid()),
    false
  )
$$;

grant execute on function public.current_market_vendor_verified() to anon, authenticated;
grant execute on function public.current_job_employer_verified() to anon, authenticated;

drop policy if exists market_listings_insert_own on public.marketplace_listings;
create policy market_listings_insert_own on public.marketplace_listings
  for insert to authenticated with check (
    public.current_market_vendor_verified()
    and vendor_id = public.current_market_vendor_id()
  );

drop policy if exists job_postings_insert_own on public.job_postings;
create policy job_postings_insert_own on public.job_postings
  for insert to authenticated with check (
    public.current_job_employer_verified()
    and employer_id = public.current_job_employer_id()
  );

-- 5. Browsers cannot promote themselves ----------------------------------------
-- The "update my own row" policy on both tables has no column restriction, so
-- without this a vendor could simply write status = 'approved' or
-- identity_status = 'verified'. The console and the backend talk to the
-- database with the service role, where auth.uid() is null, so they still can.

create or replace function public.guard_vendor_admin_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is not null then
    if new.status is distinct from old.status
       or new.identity_status is distinct from old.identity_status
       or new.is_demo is distinct from old.is_demo
       or new.user_id is distinct from old.user_id then
      raise exception 'Those shop settings are set by KuikAR, not by the shop';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists market_vendors_guard on public.marketplace_vendors;
create trigger market_vendors_guard
  before update on public.marketplace_vendors
  for each row execute function public.guard_vendor_admin_fields();

create or replace function public.guard_employer_admin_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is not null then
    if new.status is distinct from old.status
       or new.identity_status is distinct from old.identity_status
       or new.is_demo is distinct from old.is_demo
       or new.user_id is distinct from old.user_id then
      raise exception 'Those company settings are set by KuikAR, not by the company';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists job_employers_guard on public.job_employers;
create trigger job_employers_guard
  before update on public.job_employers
  for each row execute function public.guard_employer_admin_fields();

-- 6. The private bucket for ID pictures ----------------------------------------
-- No select policy on purpose: a browser cannot read what it uploaded, so an
-- image URL cannot leak. The backend signs a link only for a staff review.

insert into storage.buckets (id, name, public)
values ('identity_docs', 'identity_docs', false)
on conflict (id) do nothing;

drop policy if exists identity_docs_insert on storage.objects;
create policy identity_docs_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'identity_docs'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

commit;

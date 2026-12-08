-- ============================================================================
-- 022_job_board.sql
-- The KuikAR job board at jobs.kuikar.com: an employer applies for a company,
-- an approved company posts vacancies, and a candidate sends an application.
-- Like the marketplace, no money moves inside the board: there are no payroll,
-- escrow or fee columns, because Kuikar is not the one doing the hiring.
--
-- This file is deliberately the same shape as 015_marketplace.sql, with the
-- marketplace's nouns replaced. The board is new and every habit the marketplace
-- had to learn the hard way is written in here from the start: approval belongs
-- to KuikAR alone, an application can only arrive through the backend, the
-- moderation trail is a table rather than one overwritten column, and a company
-- whose postings are ours is marked as ours.
--
-- Run in the Supabase SQL Editor. Safe to re-run. Nothing here deletes a row.
-- ============================================================================

begin;

-- 1. Categories the console can edit ----------------------------------------
-- Work types a Nigerian candidate actually searches by, not a global taxonomy:
-- driving, trades and beauty employ far more people here than "consulting".

create table if not exists public.job_categories (
  id         int generated always as identity primary key,
  slug       text not null unique,
  name       text not null,
  sort_order int not null default 0,
  active     boolean not null default true
);

insert into public.job_categories (slug, name, sort_order) values
  ('accounting-finance',   'Accounting & finance',      1),
  ('admin-office',         'Admin & office',            2),
  ('beauty-fitness',       'Beauty & fitness',          3),
  ('construction-trades',  'Construction & trades',     4),
  ('driving-logistics',    'Driving & logistics',       5),
  ('education-teaching',   'Teaching & education',      6),
  ('engineering-technical','Engineering & technical',   7),
  ('health-care',          'Health & care',             8),
  ('hospitality-food',     'Hospitality & food',        9),
  ('it-software',          'Computer & IT',            10),
  ('media-marketing',      'Media & marketing',        11),
  ('retail-sales',         'Sales & retail',           12),
  ('security-safety',      'Security & safety',        13),
  ('other',                'Something else',           14)
on conflict (slug) do nothing;

-- 2. Employers: the companies allowed to post --------------------------------
-- user_id is the Supabase account the employer signs in with, in its own
-- @jobs.kuikar.com namespace, so a company account can never be mistaken for a
-- business member of the POS app or a shop on the marketplace. It is nullable on
-- purpose: a sample company written by KuikAR has nobody behind it, and should
-- not pretend to.
--
-- is_demo answers "is a real employer going to read this?" — see the board's
-- Example label. Only KuikAR may move it (section 6).

create table if not exists public.job_employers (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid unique,
  company_slug text not null unique,
  username     text,
  company_name text not null,
  contact_name text not null,
  phone        text not null,
  email        text,
  website      text,
  city         text,
  state        text not null,
  industry     text,
  about        text not null default '',
  logo_url     text,
  status       text not null default 'pending'
               check (status in ('pending', 'approved', 'rejected', 'suspended')),
  is_demo      boolean not null default false,
  review_note  text,
  reviewed_by  uuid,
  reviewed_at  timestamptz,
  created_at   timestamptz not null default now()
);

create index if not exists job_employers_status_idx
  on public.job_employers (status, created_at desc);

-- 3. Postings ----------------------------------------------------------------
-- An approved company posts freely, so a new vacancy is live at once; KuikAR
-- takes it down by setting status = 'removed'. `closed` is the employer's own
-- word for "someone has the job" — a stale opening is the most common complaint
-- about a board like this, so the seller-side action exists from day one.

create table if not exists public.job_postings (
  id               uuid primary key default gen_random_uuid(),
  employer_id      uuid not null references public.job_employers(id) on delete cascade,
  category_id      int  references public.job_categories(id) on delete set null,
  title            text not null check (char_length(title) between 3 and 120),
  description      text not null default '' check (char_length(description) <= 6000),
  requirements     text not null default '' check (char_length(requirements) <= 2000),
  employment_type  text not null default 'full_time'
                   check (employment_type in ('full_time', 'part_time', 'contract',
                                              'internship', 'temporary')),
  work_mode        text not null default 'onsite'
                   check (work_mode in ('onsite', 'remote', 'hybrid')),
  experience_years smallint check (experience_years is null or experience_years between 0 and 60),
  salary_type      text not null default 'fixed'
                   check (salary_type in ('fixed', 'negotiable', 'on_request')),
  salary           numeric(14,2) check (salary is null or salary >= 0),
  salary_period    text check (salary_period in ('hourly', 'daily', 'weekly',
                                                 'monthly', 'yearly', 'total')),
  openings         smallint check (openings is null or openings between 1 and 9999),
  city             text,
  state            text,
  closes_at        date,
  status           text not null default 'live'
                   check (status in ('live', 'closed', 'removed')),
  views            int not null default 0 check (views >= 0),
  created_at       timestamptz not null default now(),
  -- A number with no period is not a wage. Either say nothing, or say both.
  check (salary is null or salary_type = 'on_request' or salary_period is not null)
);

create index if not exists job_postings_browse_idx
  on public.job_postings (status, created_at desc);
create index if not exists job_postings_category_idx
  on public.job_postings (category_id) where status = 'live';
create index if not exists job_postings_employer_idx
  on public.job_postings (employer_id);
-- The board's most common question after "what is open" is "what is open near
-- me", and both are answered from this index.
create index if not exists job_postings_state_idx
  on public.job_postings (state, created_at desc) where status = 'live';

-- 4. Applications: what a candidate leaves on a vacancy ----------------------
-- Deliberately no INSERT policy. The public form posts to the backend, which
-- rate limits it per address and checks the honeypot; the database stays shut to
-- anon, so a bot cannot invent an employer_id or spray a thousand CVs.
--
-- There is no file column: a résumé upload from an anonymous stranger is a
-- storage bill and a malware vector, so a candidate leaves a link instead, and
-- the form says the employer is not sent anything they write here.

create table if not exists public.job_applications (
  id                uuid primary key default gen_random_uuid(),
  posting_id        uuid references public.job_postings(id) on delete set null,
  employer_id       uuid not null references public.job_employers(id) on delete cascade,
  applicant_name    text not null check (char_length(applicant_name) between 1 and 80),
  applicant_contact text not null check (char_length(applicant_contact) between 3 and 120),
  cv_link           text check (cv_link is null or char_length(cv_link) <= 300),
  note              text not null default '' check (char_length(note) <= 2000),
  status            text not null default 'new' check (status in ('new', 'read', 'closed')),
  employer_reply    text not null default '',
  created_at        timestamptz not null default now()
);

create index if not exists job_applications_employer_idx
  on public.job_applications (employer_id, created_at desc);

-- 5. Reports: what a candidate tells us about a company ----------------------
-- The job-board versions of the marketplace reasons, with the one that matters
-- most here named on its own: an opening that asks a candidate for money before
-- an interview is the standard scam on a Nigerian board, and a moderator needs it
-- counted rather than buried in "other".

create table if not exists public.job_reports (
  id               uuid primary key default gen_random_uuid(),
  employer_id      uuid not null references public.job_employers(id) on delete cascade,
  posting_id       uuid references public.job_postings(id) on delete cascade,
  reason           text not null
                   check (reason in ('fake', 'fee', 'dead', 'offensive', 'prohibited', 'other')),
  note             text not null default '' check (char_length(note) <= 1000),
  reporter_name    text check (reporter_name is null or char_length(reporter_name) <= 80),
  reporter_contact text check (reporter_contact is null or char_length(reporter_contact) <= 120),
  reporter_ip      text,
  status           text not null default 'open'
                   check (status in ('open', 'actioned', 'dismissed')),
  resolution       text not null default '' check (char_length(resolution) <= 1000),
  resolved_by      uuid,
  resolved_at      timestamptz,
  created_at       timestamptz not null default now()
);

create index if not exists job_reports_status_idx
  on public.job_reports (status, created_at desc);
create index if not exists job_reports_employer_idx
  on public.job_reports (employer_id);
create index if not exists job_reports_posting_idx
  on public.job_reports (posting_id) where posting_id is not null;

-- 6. The moderation trail ----------------------------------------------------
-- Its own table rather than rows added to marketplace_moderation_log: each board
-- keeps its own book, and the console's Jobs history reads one table it can name.

create table if not exists public.job_moderation_log (
  id           bigint generated always as identity primary key,
  actor        uuid,
  actor_email  text,
  action       text not null,
  target_table text not null check (target_table in ('employer', 'posting', 'application', 'report')),
  target_id    text not null,
  detail       text not null default '',
  created_at   timestamptz not null default now()
);

create index if not exists job_moderation_log_recent_idx
  on public.job_moderation_log (created_at desc);

-- 7. Who is calling ----------------------------------------------------------
-- Same two helpers as 015, pointed at job_employers. The backend signs in with
-- the service role and has no auth.uid(), so both answer null / false for it and
-- its writes pass through as "not an employer".

create or replace function public.current_job_employer_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select id from public.job_employers where user_id = auth.uid()
$$;

create or replace function public.current_job_employer_approved()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select status = 'approved' from public.job_employers where user_id = auth.uid()),
    false
  )
$$;

revoke execute on function public.current_job_employer_id() from public;
revoke execute on function public.current_job_employer_approved() from public;
grant execute on function public.current_job_employer_id() to anon, authenticated, service_role;
grant execute on function public.current_job_employer_approved() to anon, authenticated, service_role;

-- 8. A company cannot approve itself, or clear its own Example mark ----------

create or replace function public.guard_job_employer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_company uuid;
begin
  select public.current_job_employer_id() into caller_company;
  if caller_company is null then
    return new;
  end if;

  if new.status is distinct from old.status
     or new.is_demo is distinct from old.is_demo
     or new.user_id is distinct from old.user_id
     or new.company_slug is distinct from old.company_slug then
    raise exception 'Only KuikAR can change a company''s approval'
      using errcode = '42501';
  end if;

  return new;
end
$$;

revoke execute on function public.guard_job_employer() from public, anon;
grant execute on function public.guard_job_employer() to authenticated;

drop trigger if exists job_employer_guard on public.job_employers;
create trigger job_employer_guard
  before update on public.job_employers
  for each row
  execute function public.guard_job_employer();

-- 9. One company cannot become the board ------------------------------------
-- 15 live vacancies, per company, at once — less than the marketplace's 20,
-- because one employer with 40 near-identical ads is how a board starts to look
-- empty even when it is not.

create or replace function public.guard_job_posting_cap()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  live_count int;
begin
  if new.status <> 'live' or public.current_job_employer_id() is null then
    return new;
  end if;

  select count(*) into live_count
    from public.job_postings
   where employer_id = new.employer_id
     and status = 'live'
     and id <> new.id;

  if live_count >= 15 then
    raise exception 'A company keeps 15 vacancies on the board at a time. Close one to post another.'
      using errcode = '23514';
  end if;

  return new;
end
$$;

revoke execute on function public.guard_job_posting_cap() from public, anon;
grant execute on function public.guard_job_posting_cap() to authenticated;

drop trigger if exists job_posting_cap on public.job_postings;
create trigger job_posting_cap
  before insert or update of status on public.job_postings
  for each row
  execute function public.guard_job_posting_cap();

-- 10. A company cannot write into another company's folder -------------------
-- Same public bucket the marketplace and the POS app share, under jobs/<id>/.

drop policy if exists job_images_insert on storage.objects;
create policy job_images_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'item_images'
    and (storage.foldername(name))[1] = 'jobs'
    and (storage.foldername(name))[2] = public.current_job_employer_id()::text
    and public.current_job_employer_approved()
  );

drop policy if exists job_images_delete on storage.objects;
create policy job_images_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'item_images'
    and (storage.foldername(name))[1] = 'jobs'
    and (storage.foldername(name))[2] = public.current_job_employer_id()::text
  );

-- 11. Policies ----------------------------------------------------------------

alter table public.job_categories enable row level security;

drop policy if exists job_categories_read on public.job_categories;
create policy job_categories_read on public.job_categories
  for select using (active);

alter table public.job_employers enable row level security;

-- The board only ever shows approved companies; a company also reads its own row
-- whatever its status, so a pending one can read its application back.
drop policy if exists job_employers_read on public.job_employers;
create policy job_employers_read on public.job_employers
  for select using (
    status = 'approved'
    or user_id = (select auth.uid())
  );

drop policy if exists job_employers_update_own on public.job_employers;
create policy job_employers_update_own on public.job_employers
  for update using (user_id = (select auth.uid()));

alter table public.job_postings enable row level security;

drop policy if exists job_postings_read on public.job_postings;
create policy job_postings_read on public.job_postings
  for select using (
    status = 'live'
    or employer_id = public.current_job_employer_id()
  );

drop policy if exists job_postings_insert_own on public.job_postings;
create policy job_postings_insert_own on public.job_postings
  for insert to authenticated with check (
    public.current_job_employer_approved()
    and employer_id = public.current_job_employer_id()
  );

drop policy if exists job_postings_update_own on public.job_postings;
create policy job_postings_update_own on public.job_postings
  for update to authenticated
  using (employer_id = public.current_job_employer_id())
  with check (employer_id = public.current_job_employer_id());

drop policy if exists job_postings_delete_own on public.job_postings;
create policy job_postings_delete_own on public.job_postings
  for delete to authenticated using (employer_id = public.current_job_employer_id());

alter table public.job_applications enable row level security;

-- Read and answer the applications sent to you. Never write one from the browser:
-- section 4 has no INSERT policy, and that is the whole point.
drop policy if exists job_applications_read_own on public.job_applications;
create policy job_applications_read_own on public.job_applications
  for select to authenticated using (employer_id = public.current_job_employer_id());

drop policy if exists job_applications_update_own on public.job_applications;
create policy job_applications_update_own on public.job_applications
  for update to authenticated
  using (employer_id = public.current_job_employer_id())
  with check (employer_id = public.current_job_employer_id());

-- Reports and the log are enabled with no policies at all, as in 021: the board
-- writes a report through the backend and the console reads both through a
-- platform admin session, while anon and the company being reported see nothing.
alter table public.job_reports enable row level security;
alter table public.job_moderation_log enable row level security;

-- 12. Four vacancies to prove the board reads well on day one -----------------
-- Marked is_demo, so the page says Example rather than implying an employer is
-- waiting for applications. They have no user_id: nobody can sign in to them, so
-- nobody is being impersonated. Replace with a real company by deleting the four
-- postings and the two rows below, or lift the mark once a real one takes over.

insert into public.job_employers
  (id, company_slug, company_name, contact_name, phone, city, state, industry, about, status, is_demo)
values
  ('0ad8a1f2-6f4a-4f7e-9e21-2f4a7f3c1101', 'sample-works-limited', 'Sample Works Limited',
   'Amina Bello', '08000000000', 'Kano', 'Kano', 'Construction & trades',
   'A company written by KuikAR to show what a vacancy looks like on this board. Nobody is hiring here.',
   'approved', true),
  ('0ad8a1f2-6f4a-4f7e-9e21-2f4a7f3c1102', 'sample-kitchen-and-drivers', 'Sample Kitchen & Drivers',
   'Emeka Okafor', '08000000001', 'Lagos', 'Lagos', 'Hospitality & food',
   'A company written by KuikAR to show a second state on the board. Nobody is hiring here.',
   'approved', true)
on conflict (company_slug) do nothing;

insert into public.job_postings
  (id, employer_id, category_id, title, description, requirements, employment_type, work_mode,
   experience_years, salary_type, salary, salary_period, openings, city, state, status)
select
  s.id,
  e.id,
  c.id,
  s.title,
  'This opening was written by KuikAR to show the board working, so no application sent here is read by '
    || 'an employer and no job is waiting at the end of it. The real thing looks the same: the same pay '
    || 'line, the same location, the same three paragraphs of what the work actually is. ' || s.body,
  s.requirements,
  s.employment_type,
  s.work_mode,
  s.experience_years,
  s.salary_type,
  s.salary,
  s.salary_period,
  s.openings,
  s.city,
  s.state,
  'live'
from (values
  ('0ad8a1f2-6f4a-4f7e-9e21-2f4a7f3c1201'::uuid, 'sample-works-limited',  'construction-trades',
   'Site foreman with a trade background',
   'You will hold the daily list for a two-storey build, keep the material register honest and tell the '
     'owner the same day when something is short. Pay is settled monthly against the attendance sheet.',
   'Five years on a site, at least two of them holding men. Able to read a drawing. A trade certificate '
     'helps and is asked for by name, not assumed.',
   'full_time', 'onsite', 5::smallint, 'fixed', 280000, 'monthly', 1::smallint, 'Kano', 'Kano'),
  ('0ad8a1f2-6f4a-4f7e-9e21-2f4a7f3c1202'::uuid, 'sample-works-limited',  'driving-logistics',
   'Tipper truck driver, Kano to Dutse runs',
   'Three loaded runs a week on a hired tipper, logged at both ends. The truck goes back to the yard '
     'overnight and fuel is issued against a waybill, not from your own pocket.',
   'A valid PSB for a heavy vehicle and two years of runs like these. Show a waybill from your last job.',
   'full_time', 'onsite', 2::smallint, 'fixed', 160000, 'monthly', 2::smallint, 'Kano', 'Kano'),
  ('0ad8a1f2-6f4a-4f7e-9e21-2f4a7f3c1203'::uuid, 'sample-kitchen-and-drivers', 'hospitality-food',
   'Kitchen cook for a morning service',
   'Breakfast service only, six days a week, finishing by two. You run the grill and the washing up when '
     'the helper is off. Meals on duty are provided.',
   'You have worked a service before and can name what you cooked. No certificate is asked for.',
   'part_time', 'onsite', 1::smallint, 'negotiable', 90000, 'monthly', 1::smallint, 'Ikeja', 'Lagos'),
  ('0ad8a1f2-6f4a-4f7e-9e21-2f4a7f3c1204'::uuid, 'sample-kitchen-and-drivers', 'retail-sales',
   'Shop attendant for the Ikeja counter',
   'You open the counter, take money against a receipt and close it. Stock is counted with you at the end '
     'of the day so the difference is never left for you to explain alone.',
   'Comfortable with a calculator and a receipt book. Someone who has kept a counter for a year.',
   'full_time', 'onsite', 1::smallint, 'fixed', 85000, 'monthly', 3::smallint, 'Ikeja', 'Lagos')
) as s (id, company_slug, category_slug, title, body, requirements, employment_type, work_mode,
        experience_years, salary_type, salary, salary_period, openings, city, state)
join public.job_employers e on e.company_slug = s.company_slug
join public.job_categories c on c.slug = s.category_slug
on conflict (id) do nothing;

commit;

-- Verification:
--   select slug, name, active from public.job_categories order by sort_order;   -- 14 rows
--   select company_slug, company_name, status, is_demo from public.job_employers order by created_at;
--     -- expect the two sample companies approved and is_demo true, everything else false
--   select count(*) from public.job_postings where status = 'live';   -- 4 until a real company posts
--   select conname from pg_trigger where tgname in ('job_employer_guard', 'job_posting_cap');
--   select tablename, policyname, cmd from pg_policies
--     where tablename like 'job_%' order by 1, 2;
--     -- expect job_reports and job_moderation_log to be absent: no policy is the policy
--   select public.current_job_employer_approved();   -- expect false with no session
--
--   -- anon must not be able to write an application or read a report. Expect a permission error:
--   --   curl -X POST "https://<project>.supabase.co/rest/v1/job_applications" \
--   --        -H "apikey: <publishable key>" -H "Authorization: Bearer <publishable key>" \
--   --        -H "content-type: application/json" -d '{"employer_id":"<any>","applicant_name":"x","applicant_contact":"08000000000"}'
--
-- Undo:
--   drop trigger if exists job_posting_cap on public.job_postings;
--   drop trigger if exists job_employer_guard on public.job_employers;
--   drop function if exists public.guard_job_posting_cap(), public.guard_job_employer(),
--     public.current_job_employer_approved(), public.current_job_employer_id();
--   delete from storage.objects where bucket_id = 'item_images'
--     and (storage.foldername(name))[1] = 'jobs';   -- only if anything was uploaded
--   drop table if exists public.job_moderation_log, public.job_reports, public.job_applications,
--     public.job_postings, public.job_employers, public.job_categories;

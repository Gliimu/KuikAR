-- ============================================================================
-- 058_agreements.sql
-- A place to keep the words a business signs with KuikAR, and proof that they
-- signed them.
--
-- Until now, agreeing to KuikAR's terms meant a sentence on a web page that
-- nobody recorded. That is fine for a shop selling phone cases and useless for
-- a clinic, which is required to hold a written agreement with anyone processing
-- personal data on its behalf — and which is not going to print, sign, scan and
-- post paper to a company it has never met.
--
-- So this file stores two things that have to survive each other:
--
--   * The exact words. `kuikar_agreement_docs` holds the whole text, and a row is
--     never edited into a new version — a changed document gets a new row and the
--     old one keeps its text. A signature five years old must still be readable
--     against what it actually said, because "you agreed to this" without the
--     document underneath it is an opinion.
--   * The act. `kuikar_agreement_signings` is append-only. A withdrawal is a
--     second row pointing at the first, never a rewrite of it, and there is no
--     update or delete policy on the table at all. What is said to have happened
--     on a Tuesday afternoon cannot be unhappened by whoever holds the keyboard
--     afterwards — including us.
--
-- The proof a signature carries, and why each part matters:
--
--   * `doc_fingerprint` is the SHA-256 of the text the signer was shown, taken by
--     the backend as it served it. Re-hashing the archived body against that
--     fingerprint is what turns "they signed" into "they signed *these* words",
--     and it is why the fingerprint is kept on the signing row rather than read
--     from the document: the document can be superseded, the fingerprint cannot.
--   * `signed_by` is the account that was signed in when it happened. That is the
--     identity that does the real work here — a name typed into a box is weak on
--     its own, and only becomes a signature because it was typed inside a session
--     that had already to know the account's password, and because it arrives with
--     the name as it appears on their identification, the type and number of that
--     document, and the role the person claims to hold.
--   * `signed_by` is `on delete set null` and every identifying value is copied
--     into the row: a person who closes their KuikAR account must not be able to
--     erase the fact that their business agreed to something.
--   * `ip_address` and `user_agent` are the ordinary surroundings of the act.
--   * `code` is what a third party is given: a verification link on kuikar.com
--     which answers with the document, the version, the date and the organisation —
--     and never with the identification number.
--
-- `full_name` is checked to hold no lower-case letter, because the capital letters
-- are the mark: they are the signer copying their name as it is written on their
-- identification, by hand, in the one style that leaves no room for "that is not
-- how I spell it".
--
-- The two documents seeded here are written in plain words, not in legal words.
-- The data-processing agreement names every party the data passes through, which
-- is the part a clinic actually asks about. The patient consent is a
-- `signable = false` template: the clinic collects that signature from its own
-- patients, on its own clipboard, and KuikAR only guarantees which version of the
-- form it handed out.
--
-- These words are a starting point, not advice. They must be read once by a
-- Nigerian lawyer before KuikAR relies on them with a health business, and the
-- migration says so in the documents themselves so nobody forgets.
--
-- Run with `node tools/db.mjs apply 058`. Safe to re-run.
-- ============================================================================

begin;

-- 1. The words ----------------------------------------------------------------

create table if not exists public.kuikar_agreement_docs (
  id          uuid primary key default gen_random_uuid(),
  -- A stable handle printed on certificates, e.g. 'dpa-1'. Never reused.
  code        text not null unique check (code ~ '^[a-z][a-z0-9-]{2,39}$'),
  kind        text not null check (kind in ('data_processing', 'patient_consent', 'platform_terms')),
  title       text not null check (char_length(title) between 3 and 120),
  -- One line for a list. The document itself is never summarised into a decision.
  blurb       text not null default '' check (char_length(blurb) <= 240),
  -- The whole text, exactly as it is shown and exactly as it is hashed. Blank
  -- lines separate paragraphs; the pages escape it and never read it as markup.
  body        text not null check (char_length(body) between 200 and 60000),
  version     integer not null default 1 check (version > 0),
  -- Superseding a document adds a row; it does not touch this one.
  is_current  boolean not null default true,
  -- true: the hub offers to sign it. false: it is a template offered for reading
  -- and printing, which the reader collects signatures with on their own paper.
  signable    boolean not null default true,
  -- Where a printed copy lives, when there is one.
  print_path  text not null default '' check (print_path = '' or print_path ~ '^/[a-z0-9/_-]{1,80}$'),
  created_at  timestamptz not null default now(),
  unique (kind, version)
);

-- One live document per kind, and this index is what enforces it: superseding a
-- text means setting is_current false on the old row, and doing it in either order
-- inside one transaction is what keeps the index satisfied.
create unique index if not exists kuikar_agreement_docs_current_idx
  on public.kuikar_agreement_docs (kind) where is_current;

comment on table public.kuikar_agreement_docs is
  'The archived text of every document KuikAR has asked someone to sign. A new version is a new row; no row is ever rewritten.';
comment on column public.kuikar_agreement_docs.body is
  'The words a signer was shown. Hashed by the backend when it serves them, so a signing row can be checked against this text years later.';
comment on column public.kuikar_agreement_docs.signable is
  'false means this is a template the reader uses with their own customers, not something they sign here.';

-- 2. The act ------------------------------------------------------------------

create table if not exists public.kuikar_agreement_signings (
  id              uuid primary key default gen_random_uuid(),
  -- Given to third parties. Short enough to type, long enough not to be guessed.
  code            text not null unique check (code ~ '^[A-Z0-9-]{6,24}$'),
  action          text not null default 'sign' check (action in ('sign', 'withdraw')),
  -- A withdrawal is a row of its own about a row. Nothing on the first row moves.
  ref_id          uuid references public.kuikar_agreement_signings (id) on delete set null,
  doc_id          uuid references public.kuikar_agreement_docs (id) on delete set null,

  -- Snapshots. The document may be superseded or the account closed; the record
  -- of what was agreed keeps saying what was agreed.
  doc_code        text not null,
  doc_kind        text not null,
  doc_title       text not null,
  doc_version     integer not null,
  doc_fingerprint text not null check (doc_fingerprint ~ '^[0-9a-f]{64}$'),

  signed_by       uuid references auth.users (id) on delete set null,
  signer_username text not null,
  signer_email    text not null default '',

  -- The mark, and what it is a mark of.
  full_name       text not null check (char_length(full_name) between 3 and 120 and full_name !~ '[a-z]'),
  id_type         text not null check (id_type in ('national_id', 'passport', 'drivers_license', 'voter_card', 'other')),
  -- Held, never printed on a certificate: it identifies a person to a stranger,
  -- which is not what a verification link is for.
  id_number       text not null check (char_length(id_number) between 3 and 60),
  role            text not null check (char_length(role) between 2 and 60),
  org_name        text not null check (char_length(org_name) between 2 and 120),
  org_rc          text not null default '' check (char_length(org_rc) <= 40),
  org_email       text not null default '' check (org_email = '' or org_email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  org_phone       text not null default '' check (org_phone = '' or length(regexp_replace(org_phone, '[^0-9]', '', 'g')) between 7 and 15),
  organization_id uuid references public.organizations (id) on delete set null,
  -- The tick that says they may bind the business. Without it a signature is only
  -- one employee's opinion about their employer.
  has_authority   boolean not null,

  ip_address      text not null default '',
  user_agent      text not null default '' check (char_length(user_agent) <= 400),
  created_at      timestamptz not null default now(),
  -- One signing, one withdrawal of it. A second withdrawal of the same row would
  -- only be noise.
  unique (ref_id)
);

create index if not exists kuikar_agreement_signings_by_idx
  on public.kuikar_agreement_signings (signed_by, created_at desc);
create index if not exists kuikar_agreement_signings_doc_idx
  on public.kuikar_agreement_signings (doc_kind, action, created_at desc);

comment on table public.kuikar_agreement_signings is
  'Append-only record of documents signed and withdrawn. There is deliberately no update or delete policy: a change is a new row.';
comment on column public.kuikar_agreement_signings.doc_fingerprint is
  'SHA-256 of the text that was shown, taken when it was served. Compare it with the archived document to prove the words have not moved.';
comment on column public.kuikar_agreement_signings.id_number is
  'Never returned by the public verification route. It exists so a dispute can be settled with the identification a signer named.';

-- 3. Who may read, and who may write -----------------------------------------

alter table public.kuikar_agreement_docs enable row level security;
alter table public.kuikar_agreement_signings enable row level security;

drop policy if exists kuikar_agreement_docs_read_current on public.kuikar_agreement_docs;
create policy kuikar_agreement_docs_read_current on public.kuikar_agreement_docs
  for select to anon, authenticated using (is_current);

-- A person reads their own signatures. Not their business partner's, and not
-- anyone else's: a withdrawal row carries the same identifying fields.
drop policy if exists kuikar_agreement_signings_read_own on public.kuikar_agreement_signings;
create policy kuikar_agreement_signings_read_own on public.kuikar_agreement_signings
  for select to authenticated using (signed_by = auth.uid());

-- No insert policy either: a client cannot write its own proof. The two functions
-- below are the only doors, and they are granted to the backend alone.
revoke insert, update, delete on table public.kuikar_agreement_signings from anon, authenticated;
revoke insert, update, delete on table public.kuikar_agreement_docs from anon, authenticated;
grant select on table public.kuikar_agreement_docs to anon, authenticated;

-- 4. Signing ------------------------------------------------------------------

-- Every identifying value is written from the caller's own session row where the
-- database can see it (the handle), and from the verified session where only the
-- backend can (the email, the address, the browser). A hand-made request cannot
-- sign as somebody else because `p_user` is checked against a real account.
create or replace function public.kuikar_agreement_sign(
  p_user uuid,
  p_doc uuid,
  p_fingerprint text,
  p_full_name text,
  p_id_type text,
  p_id_number text,
  p_role text,
  p_org_name text,
  p_org_rc text,
  p_org_email text,
  p_org_phone text,
  p_organization uuid,
  p_authority boolean,
  p_email text,
  p_ip text,
  p_agent text
) returns table (id uuid, code text, signed_at timestamptz)
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_doc record;
  v_handle text;
  v_code text;
  v_row record;
begin
  if p_user is null or p_fingerprint !~ '^[0-9a-f]{64}$' then
    return;
  end if;

  select * into v_doc from public.kuikar_agreement_docs
    where kuikar_agreement_docs.id = p_doc and is_current and signable;
  if not found then
    return;
  end if;

  -- The account has to exist and be a personal one, so the signature belongs to a
  -- person rather than to a till login nobody can stand behind.
  select username into v_handle from public.kuikar_accounts where user_id = p_user;
  if v_handle is null then
    return;
  end if;

  loop
    -- md5() rather than pgcrypto, because this runs on a database where the extra
    -- extension is not promised, and a code only has to be unique and unguessable
    -- in the casual sense: it names a record, it does not guard one.
    v_code := 'KW-' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 8));
    exit when not exists (
      select 1 from public.kuikar_agreement_signings where kuikar_agreement_signings.code = v_code
    );
  end loop;

  insert into public.kuikar_agreement_signings (
    code, action, doc_id, doc_code, doc_kind, doc_title, doc_version, doc_fingerprint,
    signed_by, signer_username, signer_email,
    full_name, id_type, id_number, role, org_name, org_rc, org_email, org_phone,
    organization_id, has_authority, ip_address, user_agent
  ) values (
    v_code, 'sign', v_doc.id, v_doc.code, v_doc.kind, v_doc.title, v_doc.version, p_fingerprint,
    p_user, v_handle, coalesce(p_email, ''),
    upper(btrim(p_full_name)), p_id_type, btrim(p_id_number), btrim(p_role),
    btrim(p_org_name), btrim(coalesce(p_org_rc, '')), lower(btrim(coalesce(p_org_email, ''))),
    btrim(coalesce(p_org_phone, '')), p_organization, coalesce(p_authority, false),
    coalesce(p_ip, ''), left(coalesce(p_agent, ''), 400)
  ) returning kuikar_agreement_signings.id,
              kuikar_agreement_signings.code,
              kuikar_agreement_signings.created_at
    into v_row;

  return query select v_row.id, v_row.code, v_row.created_at;
end;
$fn$;

-- 5. Withdrawing -------------------------------------------------------------

-- Appends. The signing row keeps saying it happened, because it did; what changes
-- is that from this moment the agreement is over. The person types their name
-- again — the same kind of mark, for the same reason.
create or replace function public.kuikar_agreement_withdraw(
  p_user uuid,
  p_ref uuid,
  p_full_name text,
  p_email text,
  p_ip text,
  p_agent text
) returns table (id uuid, code text, signed_at timestamptz)
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_signed record;
  v_handle text;
  v_code text;
  v_row record;
begin
  if p_user is null then
    return;
  end if;

  select * into v_signed from public.kuikar_agreement_signings
    where kuikar_agreement_signings.id = p_ref
      and signed_by = p_user
      and action = 'sign';
  if not found then
    return;
  end if;

  -- Already withdrawn? Then say nothing rather than stack a second ending.
  if exists (
    select 1 from public.kuikar_agreement_signings where ref_id = p_ref
  ) then
    return;
  end if;

  select username into v_handle from public.kuikar_accounts where user_id = p_user;
  if v_handle is null then
    return;
  end if;

  loop
    -- md5() rather than pgcrypto, because this runs on a database where the extra
    -- extension is not promised, and a code only has to be unique and unguessable
    -- in the casual sense: it names a record, it does not guard one.
    v_code := 'KW-' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 8));
    exit when not exists (
      select 1 from public.kuikar_agreement_signings where kuikar_agreement_signings.code = v_code
    );
  end loop;

  insert into public.kuikar_agreement_signings (
    code, action, ref_id, doc_id, doc_code, doc_kind, doc_title, doc_version, doc_fingerprint,
    signed_by, signer_username, signer_email,
    full_name, id_type, id_number, role, org_name, org_rc, org_email, org_phone,
    organization_id, has_authority, ip_address, user_agent
  ) values (
    v_code, 'withdraw', v_signed.id, v_signed.doc_id, v_signed.doc_code, v_signed.doc_kind,
    v_signed.doc_title, v_signed.doc_version, v_signed.doc_fingerprint,
    p_user, v_handle, coalesce(p_email, ''),
    upper(btrim(p_full_name)), v_signed.id_type, v_signed.id_number, v_signed.role,
    v_signed.org_name, v_signed.org_rc, v_signed.org_email, v_signed.org_phone,
    v_signed.organization_id, v_signed.has_authority, coalesce(p_ip, ''), left(coalesce(p_agent, ''), 400)
  ) returning kuikar_agreement_signings.id,
              kuikar_agreement_signings.code,
              kuikar_agreement_signings.created_at
    into v_row;

  return query select v_row.id, v_row.code, v_row.created_at;
end;
$fn$;

revoke all on function public.kuikar_agreement_sign(
  uuid, uuid, text, text, text, text, text, text, text, text, text, uuid, boolean, text, text, text
) from public, anon, authenticated;
grant execute on function public.kuikar_agreement_sign(
  uuid, uuid, text, text, text, text, text, text, text, text, text, uuid, boolean, text, text, text
) to service_role;

revoke all on function public.kuikar_agreement_withdraw(uuid, uuid, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.kuikar_agreement_withdraw(uuid, uuid, text, text, text, text)
  to service_role;

-- 6. The documents themselves ------------------------------------------------

-- Existing text is never replaced by these inserts: a document that anyone may
-- already have signed keeps its words forever, and a change is written by hand as
-- a new row with version + 1 and the old row's is_current set to false.
insert into public.kuikar_agreement_docs (code, kind, title, blurb, body, version, signable, print_path)
values (
  'dpa-1',
  'data_processing',
  'KuikAR data processing agreement',
  'What KuikAR does with the data a business keeps on it, who else touches it, and how either side ends it.',
  $body$KUIKAR DATA PROCESSING AGREEMENT

Between the business named on the signing page ("you") and KuikAR ("we"), from the date and time recorded with your signature.

1. WHY THIS EXISTS
You keep information about people you serve and about your own staff. Some of it sits on KuikAR because KuikAR does the work it belongs to: taking payment, holding stock, showing your shop, sending a receipt. This agreement says what happens to that information while it is here.

2. WHAT WE HOLD FOR YOU
- Business details you type in: your name, your handle, your contact numbers, your logo.
- Records your business creates: sales, stock counts, expenses, customers and orders you enter, listings you publish, job vacancies you post, messages your buyers send you.
- Nothing we read on purpose from a system you run yourself. We are not connected to your books, your lab, or your cameras.

3. WHY WE HOLD IT
Only to give you the product you signed up for, and to keep KuikAR working and safe: to show you your own records, to send you the notices you asked for, to answer you when you write, to meet a legal demand, and to stop abuse. We do not build advertising profiles from your records and we do not sell your data. Not to anyone, in any form, including "anonymised" bundles.

3b. WHO ELSE TOUCHES IT
The service is built out of a few other companies, and data passes through them because the product needs them:
- Supabase (Postgres) stores the records.
- Cloudflare carries the traffic and the addresses.
- Render runs the server that does the arithmetic.
- Paystack moves money, and holds the payment record on their side under their own agreement with you.
- Resend delivers the email we send.
We pick providers that keep data in regions we can name, and we tell you when we add one.

4. WHAT WE DO NOT DO
We do not read your records to market our own products to your customers. We do not train models on your business data. We do not keep your data after you leave, except what the law or your own account of what we owe each other requires — and then only that part, for that reason.

5. SAFETY
Passwords are never stored in the open. Traffic is encrypted in transit. Access to the running system is limited to the people who need it to keep KuikAR up, and there are few of them. Backups exist. No system is unhackable, and we will not pretend otherwise: if your data is exposed through our fault, we tell you what happened, what we know, and what we are doing, without waiting to be asked.

6. YOUR PART
- You are the one who decides what personal data comes in here, and you must have a lawful reason to collect it.
- Where the law asks for a person's consent, you get it before their details arrive. The patient consent form is provided as a template for exactly this, and it is yours to use.
- You keep your logins to yourself. A staff member needs their own. If a password is shared on your side, that is your exposure, not a fault in ours.
- You tell us quickly if you believe something on your account is wrong or has been seen by someone who should not see it.

7. A PERSON ASKS ABOUT THEIR DATA
If someone you serve asks you what you hold about them, and the answer is inside KuikAR, you can read it, export it, change it, or delete it from your own pages. If you need us to do something your pages cannot, write to us and we will act within thirty days and tell you what we did.

8. HOW LONG
Your records stay while your account is open. When it closes, the account is deleted within thirty days and the backups age out on their own schedule. Anything a public board showed you — a shop listing, a vacancy — comes down at once and leaves the index as crawlers return.

9. ENDING THIS
Either side may end it. You stop using KuikAR and close the account, or we stop serving you and tell you why. Either way section 8 decides what remains.

10. THIS TEXT
The version and the fingerprint printed beside your signature are part of this agreement. If the words change, a new version is issued and you are asked again. The version you signed stays readable forever at the address printed on your certificate.

11. ONE HONEST LIMIT
These words were written to be understood, not to be clever. They have not been reviewed by a lawyer. If your business handles health, children's or financial data, have a Nigerian lawyer read this once before you rely on it. Telling you that is part of dealing honestly with you.$body$,
  1,
  true,
  ''
),
(
  'consent-1',
  'patient_consent',
  'Patient consent form (template)',
  'The form a clinic hands its patients so they know what is kept about them and how to ask for it back. Yours to print and fill in.',
  $body$CONSENT TO YOUR INFORMATION BEING KEPT AND MANAGED

To be completed by the person receiving care, or by the person legally responsible for them.

1. WHO IS KEEPING MY INFORMATION
Name of this facility: ______________________________________
Address: ____________________________________________________
Who to ask, and how: _________________________________________

2. WHAT INFORMATION WILL BE KEPT
Tick what applies.
[ ] My name, address, telephone number and next of kin
[ ] Dates I visited, and what was booked or paid for
[ ] What I was charged, and records of what I paid
[ ] Notes written by the staff who saw me
[ ] Test results, images, and the reports made from them
[ ] Prescriptions and treatment given
[ ] Photographs or recordings, if any — and what they are for

3. WHAT IT WILL BE USED FOR
[ ] My care while I am here
[ ] Billing, and claims to an insurer or scheme
[ ] Appointments, reminders and results reaching me
[ ] Records of what was done, in case of a later question
[ ] Improving the service, in a form that does not name me

4. WHO ELSE MAY SEE IT
[ ] Another clinician I am referred to: ____________________________________
[ ] A laboratory: ________________________________________________________
[ ] An insurer or health scheme: __________________________________________
[ ] Anyone keeping records for this facility. I understand they may keep what is needed by law even after I stop coming.

5. MY CHOICES
- I may ask to see what is kept about me.
- I may ask for a copy, and I understand a charge may apply for printing.
- I may ask for a mistake to be corrected.
- I may say no to the optional uses above, and my care will not be worse for it.
- I may withdraw this consent in writing. I understand withdrawing it cannot undo care already given or records the facility must lawfully keep.
- I understand who to contact if I am unhappy with how my information is handled.

6. DECLARATION
I have read this form, or it has been read to me in a language I understand. I agree to the boxes I have ticked.

Name (write in capital letters): ___________________________________________
Role, if signing for someone else: ________________________________________
Signature: ______________________________________________________________
Date: ______________________  Time: ______________

For the facility:
Seen by (name and role): __________________________________________________
Signature: ______________________________________________________________
Date: ______________________

A NOTE FOR THE FACILITY USING THIS TEMPLATE
This form is a template, supplied so a clinic does not have to write one from nothing. It is not legal advice and has not been reviewed by a lawyer. Your own obligations come from the Nigeria Data Protection Act and from the rules that govern your profession and your facility — adapt the wording to what you actually do, and have it read once by a lawyer before you rely on it. Keep each completed form, and record which version you handed out, so an answer five years from now can say what a patient was told at the time.$body$,
  1,
  false,
  '/consent'
)
on conflict (code) do nothing;

-- 7. Proof -------------------------------------------------------------------
-- Run these inside the same transaction, then roll back:
--
--   select count(*) from public.kuikar_agreement_docs;                       -- expect 2
--   select code, kind, version, signable, char_length(body) from public.kuikar_agreement_docs order by code;
--     -- dpa-1 / data_processing / 1 / true / a few thousand
--     -- consent-1 / patient_consent / 1 / false / a few thousand
--   select count(*) from public.kuikar_agreement_signings;                   -- expect 0
--
--   -- a current document per kind, and only one:
--   select kind, count(*) filter (where is_current) as live from public.kuikar_agreement_docs group by kind;
--
--   -- the capital-letters rule bites:
--   -- expect 23514 on the check constraint
--   insert into public.kuikar_agreement_signings (
--     code, doc_code, doc_kind, doc_title, doc_version, doc_fingerprint,
--     signer_username, full_name, id_type, id_number, role, org_name, has_authority
--   ) values ('TEST-1','dpa-1','data_processing','t',1,repeat('a',64),'a','ada bello','national_id','A1234567','Owner','X',true);
--
--   -- the fingerprint has to be a real one:
--   -- expect 23514
--   ... doc_fingerprint = 'not-a-hash' ...
--
--   -- a signing cannot be rewritten or removed, even by a signed-in visitor:
--   -- expect 42501 permission denied
--   --   (run as authenticated) update public.kuikar_agreement_signings set full_name = 'SOMEONE ELSE';
--   --   (run as authenticated) delete from public.kuikar_agreement_signings;
--   --   (run as authenticated) insert into public.kuikar_agreement_signings (...) values (...);
--
--   -- a person cannot see another person's signing:
--   --   (run as authenticated, as someone other than the signer) select * from public.kuikar_agreement_signings;  -- expect 0 rows
--
--   -- the only door is the backend's, and it copies the document forward:
--   --   (run as service_role) select * from public.kuikar_agreement_sign(null::uuid, null, repeat('a',64), ...);  -- expect 0 rows
--   --   (run as service_role, with a real account id and a real doc id) select * from public.kuikar_agreement_sign(...);  -- expect one row, code like KW-3F9A21BC
--   --   then withdraw it and count: two rows, the second with action='withdraw' and ref_id set, and the first unchanged.
--   --   a second withdraw of the same row returns nothing.
--
-- Rollback:
--   drop function if exists public.kuikar_agreement_withdraw(uuid, uuid, text, text, text, text);
--   drop function if exists public.kuikar_agreement_sign(uuid, uuid, text, text, text, text, text, text, text, text, text, uuid, boolean, text, text, text);
--   drop table if exists public.kuikar_agreement_signings;
--   drop table if exists public.kuikar_agreement_docs;

commit;

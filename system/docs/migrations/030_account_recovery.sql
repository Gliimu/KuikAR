-- ============================================================================
-- 030_account_recovery.sql
--
-- A way back in for a personal KuikAR account (<username>@kuikar.com).
--
-- The handle is a name, not a mailbox — nothing is ever delivered to
-- <username>@kuikar.com — so a forgotten password had no path home and the
-- account, with the shortlist kept on it, was simply lost. Two paths are built
-- here, and they cost different things to run:
--
--   1. Private recovery questions. The person picks two from a fixed list and
--      KuikAR keeps only a salted hash of each answer. Answering both unlocks a
--      new password with nothing sent anywhere, so this path works today.
--   2. A verified recovery contact. A one-time code goes to the email address
--      the person saved. That needs a sender KuikAR does not have yet (see the
--      backend's mail.js), so the code columns stay unused until a key is in
--      the Render environment. A phone number can still be saved and read back
--      by its owner; it just cannot be verified, and the page says so instead
--      of pretending.
--
-- contact_hash is the load-bearing part of the design. Verification is stored
-- as a hash of the exact text it was granted to, so editing the contact —
-- including the direct row update the market's own account page makes — drops
-- the verified mark by itself. No trigger, and nothing a browser asserts.
--
-- Deliberately a separate table with NO policies, the way identity_checks is
-- in 027. A hashed answer is still somebody's mother's first name, and an
-- owner's own access token should not be able to read the table back and grind
-- at it offline.
-- ============================================================================

begin;

create table if not exists public.kuikar_account_recovery (
  account_id uuid primary key references public.kuikar_accounts(id) on delete cascade,

  -- Path 2: the contact, and proof it was once reachable.
  contact_hash text check (contact_hash is null or char_length(contact_hash) = 64),
  contact_verified_at timestamptz,
  -- "<salt>:<sha256>" — the salt travels with the digest, so the column is longer
  code_hash text check (code_hash is null or char_length(code_hash) <= 200),
  code_expires_at timestamptz,
  code_sent_at timestamptz,

  -- Path 1: [{"id":4,"salt":"<32 hex>","hash":"<64 hex>"}], two of them.
  questions jsonb not null default '[]'::jsonb
    check (jsonb_array_length(questions) <= 3),
  questions_set_at timestamptz,

  -- One counter for both paths, so neither can be ground at.
  attempts int not null default 0 check (attempts >= 0),
  locked_until timestamptz,

  updated_at timestamptz not null default now()
);

comment on table public.kuikar_account_recovery is
  'Recovery settings for one personal account. Service role only: it holds the proof that a contact was reachable and the hashed answers to the private questions.';
comment on column public.kuikar_account_recovery.contact_hash is
  'HMAC-SHA256 (keyed with a server secret) of recovery_contact as it stood when the code was passed. A different hash means the contact was edited since, which silently takes the verified mark away.';
comment on column public.kuikar_account_recovery.code_hash is
  'sha256 of the six-digit code plus its salt. The code itself is never stored, and it is spent the moment it is accepted.';
comment on column public.kuikar_account_recovery.questions is
  'The chosen question ids with a salt and hash per answer. The answer is never stored, so a leak here does not leak what the person typed.';
comment on column public.kuikar_account_recovery.locked_until is
  'Set after too many wrong answers or wrong codes on this account. It pauses recovery; it does not sign anybody out.';

alter table public.kuikar_account_recovery enable row level security;

revoke all on public.kuikar_account_recovery from anon, authenticated;

-- Proof it landed, from the dashboard or with the publishable key:
--   select * from public.kuikar_account_recovery limit 1;  -- anon: 42501, not an empty list
--   select relrowsecurity from pg_class where relname = 'kuikar_account_recovery';  -- true

commit;

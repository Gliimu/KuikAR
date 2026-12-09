-- ============================================================================
-- 026_account_preferences.sql
-- Preferences stop belonging to the device and start belonging to the person.
--
-- One KuikAR account is the whole sign-in: the light or dark board, the money a
-- price is read in, the language, and the part of the country a buyer watches.
-- The backend writes this object after checking every key against the same
-- lists the pages draw from, so a hand-made request cannot store junk here.
--
-- Nothing is backfilled. A { } column means "no choice yet", and every product
-- falls back to what the device already holds, exactly as it did before.
--
-- Run in the Supabase SQL Editor. Safe to re-run.
-- ============================================================================

begin;

alter table public.kuikar_accounts
    add column if not exists preferences jsonb not null default '{}'::jsonb;

comment on column public.kuikar_accounts.preferences is
    'Account-wide display preferences: {theme, language, currency, region}. Written by the backend after validating each key.';

commit;

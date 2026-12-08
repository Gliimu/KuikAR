-- 014_first_login_password_change.sql
--
-- Every member used to start on one shared password, so guessing it once opened
-- every business on the platform. New and reset accounts now get their own
-- random password that stops working as the only credential once the member has
-- replaced it; this column is what forces that step.
--
-- Safe to run at any time. Existing accounts keep false and sign in exactly as
-- before, so nobody is locked out mid-shift.

alter table public.profiles
  add column if not exists must_change_password boolean not null default false;

comment on column public.profiles.must_change_password is
  'True until the member replaces the password their manager handed out.';

-- Existing members are left alone on purpose: their stored password is a hash,
-- so nothing can tell which of them were ever created with the old shared word.
-- A manager who suspects one resets it from the Management page, which now
-- issues a random password and sets this flag.

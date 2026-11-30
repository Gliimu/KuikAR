-- 010: record how each sale was paid.
--
-- The POS now offers Transfer, Cash, Card and Others; "Others" requires a
-- short note (e.g. "POS terminal was down"). The app keeps selling even if
-- this migration has not been run yet.

begin;

alter table public.sales
    add column if not exists payment_method text,
    add column if not exists payment_note text;

commit;

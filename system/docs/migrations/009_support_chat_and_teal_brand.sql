-- 009: two-way support chat columns and the teal platform palette.
--
-- platform_messages now carries who wrote each message, so a business and the
-- platform team can hold a conversation. Existing rows were written by the
-- platform, hence the 'platform' default.

begin;

alter table public.platform_messages
    add column if not exists sender_role text not null default 'platform',
    add column if not exists sender_name text,
    add column if not exists platform_read_at timestamptz;

create index if not exists platform_messages_org_created_idx
    on public.platform_messages (organization_id, created_at);

-- Move businesses still on the old brown/gold defaults to the teal palette.
update public.organizations
set primary_color = '#0E5D52'
where primary_color is null
   or lower(primary_color) in ('#6b4a2b', '#f5a623', '#b8860b');

update public.organizations
set button_color = '#0E5D52'
where button_color is null
   or lower(button_color) in ('#6b4a2b', '#b8860b', '#f5a623');

commit;

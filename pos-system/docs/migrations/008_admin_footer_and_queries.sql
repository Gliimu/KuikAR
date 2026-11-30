-- 008: Admin-managed footer links and the platform queries inbox.
--
-- Footer links are platform pages flagged in_footer, ordered by sort_order.
-- platform_queries receives messages from the public Support form; rows are
-- written and read by the backend service role only (no anon policies).

begin;

alter table public.platform_pages
    add column if not exists in_footer boolean not null default true,
    add column if not exists sort_order integer not null default 0;

update public.platform_pages
set sort_order = case slug
    when 'terms' then 10
    when 'privacy' then 20
    when 'support' then 30
    when 'blog' then 40
    when 'training' then 50
    else 100
end
where sort_order = 0;

create table if not exists public.platform_queries (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid references public.organizations(id) on delete set null,
    name text not null,
    contact text,
    message text not null,
    created_at timestamptz not null default now(),
    read_at timestamptz
);

alter table public.platform_queries enable row level security;

create index if not exists platform_queries_created_at_idx
    on public.platform_queries (created_at desc);

-- Move businesses still on the old gold defaults to the brown brand palette.
-- Customised colors are left untouched.
update public.organizations
set primary_color = '#6B4A2B'
where primary_color is null or primary_color in ('#F5A623', '#f5a623');

update public.organizations
set button_color = '#6B4A2B'
where button_color is null or button_color in ('#b8860b', '#B8860B');

commit;

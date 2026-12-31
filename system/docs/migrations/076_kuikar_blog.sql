-- 076_kuikar_blog.sql
-- The blog stops being a product a business signs up to, and becomes KuikAR's own page: news and what's new, written by us.
--
-- The owner's word on 2026-12-30: "remove the blog feature (product completely) we no longer need it. Blog is only going to be
-- for the kuikar admin to upload updates and it's news and what's new." That is a change of who writes, not a delete button.
-- 052 built a publishing product — a page per business, a moderation queue, a takedown state, a per-business cap, a view
-- counter with a day bucket, a picture folder, one screened link out of every post. All of that exists to hold strangers'
-- words accountable, and once only KuikAR writes, there is no stranger to hold accountable. So this file drops that schema
-- rather than leaving it dark, and raises one small table in its place.
--
-- What the new page keeps from the old design, because those were rules rather than features:
--   * Plain paragraphs, no HTML. A post that can only be paragraphs cannot smuggle a script into a page that kuikar.com
--     signs its name to.
--   * One address per entry, made of lowercase words, so an address typed from memory and one copied from a share sheet
--     agree. `blog.kuikar.com/<business>` becomes `blog.kuikar.com/<words>`.
--   * A published entry is dated. The list is ordered by the date and a reader judges a "what's new" item by it, so an
--     entry cannot go out undated any more than it can go out untitled.
--
-- What is deliberately not here:
--   * Views, readers, shares, a comment door. Nobody is being measured and nobody is replying.
--   * Draft-versus-live-versus-removed states. There is no third party's content to moderate, so one boolean is the
--     whole distinction: written, or out.
--   * A picture column. The old one pointed into Storage and its folder was pruned by 065 when the posts went. Adding a
--     cover image is a separate decision with a bucket behind it; the page reads as a newspaper column without one, and
--     this file does not quietly create a dependency on a bucket policy that has never been proved to work.
--   * A per-business or per-author link. The old rule that a post may carry exactly one screened way out existed because
--     a business was steering a reader somewhere. KuikAR writing about KuikAR needs none.

begin;

-- ─── 1. The publishing product goes ──────────────────────────────────────────────
--
-- Two tables, two functions, one setting. The order matters only for the foreign key: `blog_seen` hangs off
-- `blog_posts`, so it goes first, and dropping `blog_posts` would cascade to it anyway.
drop table if exists public.blog_seen;
drop table if exists public.blog_posts;
drop function if exists public.blog_post_view(uuid, text);
drop function if exists public.blog_posts_sweep();

-- The cap the console used to hold "how many posts a business may have live". It governed a thing that can no longer
-- happen, and a settings column nobody reads is how a future reader concludes a limit still exists.
alter table public.platform_settings drop column if exists blog_live_max;

-- 006 seeded a row in `platform_pages` so the till had a Blog menu item. Its words are the placeholder it shipped with
-- ("News and product updates from KuikAR are coming soon."), and the footer no longer takes Blog from that table: it
-- prints the link from the repo, the same way it prints Terms and Privacy. The row goes with the product it described.
delete from public.platform_pages where slug = 'blog';

-- The `kuikar-blog` Storage bucket is left alone. 065 pruned its folders when the posts were deleted, so it holds
-- nothing a person wrote; dropping a bucket is a deletion in the storage plane rather than in this schema, and that is
-- the owner's call rather than a migration's.

-- ─── 2. KuikAR's own entries ─────────────────────────────────────────────────────
create table if not exists public.kuikar_blog (
    id           uuid primary key default gen_random_uuid(),
    -- The words inside the address: blog.kuikar.com/records-goes-live. Lowercase and hyphenated for the same reason
    -- 052 made them lowercase — a typed address and a pasted one have to agree.
    slug         text not null unique
        check (slug ~ '^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$'),
    -- Two words, because the page is two kinds of thing: `update` is what shipped, `news` is what is happening.
    -- Anything else is a category invented by whoever typed it, which is how a two-word list becomes forty.
    kind         text not null default 'update' check (kind in ('update', 'news')),
    title        text not null check (char_length(btrim(title)) between 4 and 140),
    -- The line under the headline on the list. Empty means the list prints the opening of the body instead, so an
    -- entry with no standfirst is not a hole in the page.
    standfirst   text not null default '' check (char_length(standfirst) <= 240),
    -- Paragraphs, separated by a blank line, rendered as text rather than HTML.
    body         text not null default '' check (char_length(body) <= 40000),
    -- Written, or out. An entry is invisible until this flips, which is what lets the console hold a draft.
    published    boolean not null default false,
    -- When a reader could first see it. The list orders by this, so it is stamped by the door that publishes rather
    -- than typed, and it is not cleared if an entry is put back to draft: the day it first appeared stays true.
    published_at timestamptz,
    -- The byline, as words. A name, not an account: the page is public and KuikAR does not print an identity a reader
    -- cannot use, any more than the tracking page prints a rider's number.
    author_name  text not null default 'The KuikAR team'
        check (char_length(btrim(author_name)) between 2 and 60),
    created_at   timestamptz not null default now(),
    updated_at   timestamptz not null default now(),

    constraint kuikar_blog_published_is_dated
        check (published = false or published_at is not null),
    -- An entry goes out with something to read. The console may keep a titled stub as a draft, but not publish one.
    constraint kuikar_blog_published_has_body
        check (published = false or char_length(btrim(body)) >= 40)
);

-- The list is the page, and the page asks one question: what is out, newest first.
create index if not exists kuikar_blog_published_idx on public.kuikar_blog (published, published_at desc);

comment on table public.kuikar_blog is
  'KuikAR''s own news, at blog.kuikar.com — what the platform shipped and what is happening. Written by a platform '
  'admin in the console and by nobody else: a business has no page here, which is the whole difference from the '
  'publishing product 052 built. No views, no comments, no links out, no pictures.';
comment on column public.kuikar_blog.published_at is
  'When a reader could first see it, stamped by the door that publishes. Putting an entry back to draft keeps the '
  'stamp, because the day it first appeared is a fact about the past.';
comment on column public.kuikar_blog.author_name is
  'The byline as words, defaulted to "The KuikAR team". Deliberately not a foreign key to an account: the page is '
  'public and prints no identity a reader could use.';

-- ─── 3. Who may touch it ────────────────────────────────────────────────────────
--
-- Nothing here is readable from a browser. The public page reads `/api/blog`, which returns a fixed field list —
-- kind, title, standfirst, body, date, byline — and the console reads `/api/admin/blog/posts`, which adds the drafts.
-- Keeping the table out of both browser roles is what makes that field list a rule rather than a suggestion, and it is
-- the same shape 075 gave the delivery desk.
revoke all on public.kuikar_blog from anon;
revoke all on public.kuikar_blog from authenticated;
revoke all on public.kuikar_blog from public;
grant select, insert, update, delete on public.kuikar_blog to service_role;

alter table public.kuikar_blog enable row level security;
alter table public.kuikar_blog force row level security;

create policy kuikar_blog_service on public.kuikar_blog
    for all to service_role
    using (true) with check (true);

comment on policy kuikar_blog_service on public.kuikar_blog is
  'service_role only, and no policy for any other role: the public page and the console both go through the API, so '
  'whatever a browser sees is decided by the door, not by a grant.';

commit;

-- ─── Verification ───────────────────────────────────────────────────────────────
-- Safe reads, run after the apply:
--
--   -- The old product's objects are gone:
--   select table_name from information_schema.tables
--    where table_schema = 'public' and table_name in ('blog_posts','blog_seen','kuikar_blog');
--   --   expect: kuikar_blog only.
--   select count(*) from information_schema.columns
--    where table_schema = 'public' and table_name = 'platform_settings' and column_name = 'blog_live_max';
--   --   expect: 0
--   select proname from pg_proc where proname in ('blog_post_view','blog_posts_sweep');
--   --   expect: no rows.
--
--   -- The till's seeded Blog page row is gone, and nothing else in that table moved:
--   select slug, title from public.platform_pages order by sort_order, slug;
--   --   expect: support and the owner's own pages, no blog.
--
--   -- The browser roles hold nothing, the key holds everything:
--   select grantee, privilege_type from information_schema.role_table_grants
--    where table_schema = 'public' and table_name = 'kuikar_blog' order by grantee, privilege_type;
--   --   expect: service_role select/insert/update/delete, and no rows for anon or authenticated.
--
--   -- An entry cannot be published undated or empty, and a slug cannot be typed into the shape of an address:
--   begin;
--   insert into public.kuikar_blog (slug, title, body, published)
--     values ('test-entry', 'A test entry with length', 'x', true);           -- expect: it raises (body too short)
--   insert into public.kuikar_blog (slug, title, body)
--     values ('Bad Slug', 'A test entry with length', repeat('word ', 20));   -- expect: it raises (not lowercase)
--   rollback;
--
-- ─── Rollback ───────────────────────────────────────────────────────────────────
--   drop policy if exists kuikar_blog_service on public.kuikar_blog;
--   drop table if exists public.kuikar_blog;
--   -- The old schema does not come back by running this backwards. 052 recreates `blog_posts`, `blog_seen`, both
--   -- functions and `platform_settings.blog_live_max`, and 006 re-seeds the `platform_pages` row; the posts and the
--   -- pictures they referenced are gone either way, since this file dropped them and 065 pruned their folder first.

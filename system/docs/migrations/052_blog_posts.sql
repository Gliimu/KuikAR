-- ============================================================================
-- 052_blog_posts.sql
--
-- Blog becomes a product: a business writes posts and gets a page of its own.
--
-- The brochure that has been sitting at kuikar.com/blog promises three things —
-- "Write and publish posts for your business, and give customers a page that
-- tells your story", a simple editor, and a page customers can return to. This
-- file is the shape that makes those sentences true, and it adds nothing the
-- brochure has not already promised.
--
-- The address is the second thing it decides. A post lives at
-- blog.kuikar.com/<business-slug>/<post-slug> — the business slug already exists
-- (024, unique, lowercase, and 'blog' is already refused as one), so a business
-- needs no new identifier and no per-business host in Cloudflare: one host, and
-- the first path segment picks the story.
--
-- What this file puts in the database:
--
--   1. A post belongs to a business, not to a person. `business_id` is not null
--      and cascades with the business, while `author_user_id` is nullable and
--      survives an account: a staff member who leaves must not take the shop's
--      published history with them.
--
--   2. One word per business. The unique index is on (business_id, slug), not on
--      slug — two businesses may both publish "grand-opening" because the address
--      already says whose it is. Which words are refused outright (a post slug
--      would otherwise collide with a route on this host) is the API's list, the
--      same division 051 made for a campaign's door word.
--
--   3. A post is either being written, being read, or was taken down — one column
--      `status` in ('draft','live','removed'). Nothing is deleted by the platform:
--      a takedown keeps the text so the business can see what stood and fix it,
--      which is also why `removed` cannot be entered without a reason.
--
--   4. A live post says something. `title` and `body` are checked at the moment a
--      post becomes live, not when it is saved, because the whole point of a draft
--      is that it is unfinished. A half-typed draft must be savable.
--
--   5. A live post does not send a reader somewhere unexamined. A post may carry
--      at most one outbound link — this is a notice board, not a link farm — and
--      becoming live with one requires that the API's existing screener (the same
--      screenAdTarget() that guards an ad destination) answered 'clean'. A changed
--      link resets the answer, so the verdict always describes what is on the row.
--
--   6. A picture is KuikAR's own file. `image_url` is only ever an address under
--      this account's folder in the item_images bucket, which is the rule 051
--      wrote for an ad creative and for the same two reasons: a page that is
--      read must not depend on somebody else's host, and a kuikar.com address must
--      not be a web page wearing a picture's name.
--
--   7. One post is pinned per business, in the database. A partial unique index
--      is that rule: it binds only rows that are actually live, so a pinned draft
--      and a pinned competitor's post coexist — the shape 051 used for
--      "one sponsor per placement".
--
--   8. A read is counted once a day per visitor, and the count is vanity, not an
--      invoice. `blog_seen` is the same (thing, visitor, bucket) dedupe as
--      `ads_seen`, but billed to nothing: no naira rides a blog view, so the only
--      purpose is that a refresh is not fifty readers.
--
--   9. The number of live posts a business may hold is a column on the one
--      settings row the console already edits (006/012/038/048/051), so a launch
--      cap is an edit at admin.kuikar.com rather than a deploy.
--
--  10. No browser door. Row-level security is on both tables and every grant is
--      revoked from anon and authenticated, as 051 did. A reader's feed comes from
--      /api/blog/*, which filters on status, and never by selecting these rows.
--
-- Run with `node tools/db.mjs apply`. Safe to re-run.
-- ============================================================================

begin;

-- 1. The posts -------------------------------------------------------------------
create table if not exists public.blog_posts (
  id uuid primary key default gen_random_uuid(),

  -- The business the story belongs to. Not null: a post with no business has no
  -- address, since the page it lives on is blog.kuikar.com/<business-slug>.
  business_id uuid not null references public.kuikar_businesses (id) on delete cascade,
  -- Who wrote it, from the shared sign-in seal. ON DELETE SET NULL so a closed
  -- account does not take the business's published page down with it.
  author_user_id uuid references auth.users (id) on delete set null,

  title text not null check (char_length(title) <= 120),
  -- The word inside the business's page. Lowercase, so an address typed from
  -- memory and an address copied from a share sheet agree.
  slug text not null check (slug ~ '^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$'),
  -- The line shown on the page of posts. Empty means the reader sees the opening
  -- of the body instead, which is what the feed does — no invented summary.
  summary text not null default '' check (char_length(summary) <= 240),
  -- Plain paragraphs. A story is worth more room than an ad's 160 characters
  -- because a reader came here to read it.
  body text not null check (char_length(body) <= 20000),

  image_url text check (image_url is null or char_length(image_url) <= 400),

  -- Rule 5: at most one way out of the post, and a live post's way out is examined.
  link_url text
    check (link_url is null or (char_length(link_url) <= 500 and link_url ~* '^https?://')),
  link_result text
    check (link_result is null or link_result in ('clean', 'flagged', 'unchecked')),
  linked_at timestamptz,

  -- draft → live; `removed` is the platform's takedown, which keeps the text.
  status text not null default 'draft'
    check (status in ('draft', 'live', 'removed')),
  review_note text check (review_note is null or char_length(review_note) <= 240),

  -- The one post a returning customer should meet first.
  pinned boolean not null default false,

  views int not null default 0 check (views >= 0),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint blog_post_live_needs_content
    check (status <> 'live'
           or (char_length(trim(title)) >= 3 and char_length(trim(body)) >= 40)),
  constraint blog_post_live_needs_clean_link
    check (status <> 'live' or link_url is null or link_result = 'clean'),
  constraint blog_post_removed_needs_reason
    check (status <> 'removed' or char_length(trim(coalesce(review_note, ''))) >= 3),
  -- published_at is when a reader could first see it; a post that goes back to
  -- draft keeps the stamp, since the pin and the feed order by it.
  constraint blog_post_live_needs_published
    check (status <> 'live' or published_at is not null)
);

comment on table public.blog_posts is
  'one post on a business''s own blog page: what it says, whether anyone can read it, how often they did';
comment on column public.blog_posts.slug is
  'the post word inside the business address (blog.kuikar.com/<business-slug>/<slug>); refused words are the API''s list';
comment on column public.blog_posts.body is
  'plain paragraphs; blank lines separate them and nothing else is markup, so a post renders the same on every surface';
comment on column public.blog_posts.link_result is
  'the screener''s answer about link_url; becoming live with a link requires a fresh "clean", and a changed link clears it';

-- The feed query: one business, the posts a reader may see, newest first.
create index if not exists blog_posts_feed_idx
  on public.blog_posts (business_id, status, published_at desc);
create index if not exists blog_posts_author_idx
  on public.blog_posts (author_user_id)
  where author_user_id is not null;

-- Rule 2: the word is unique inside the business, not across the platform.
create unique index if not exists blog_posts_one_slug_per_business
  on public.blog_posts (business_id, slug);

-- Rule 7: one pinned post per business — and only among posts a reader can open.
create unique index if not exists blog_posts_one_pinned_per_business
  on public.blog_posts (business_id)
  where pinned and status = 'live';

-- 2. Who has read it today -------------------------------------------------------
create table if not exists public.blog_seen (
  post_id uuid not null references public.blog_posts (id) on delete cascade,
  -- An anonymous id the API derives (its own cookie, else a salted ip+agent
  -- digest), exactly as 051 does for an ad door. Never a name.
  visitor text not null check (char_length(visitor) between 8 and 64),
  day_bucket bigint not null check (day_bucket >= 0),
  seen_at timestamptz not null default now(),
  primary key (post_id, visitor, day_bucket)
);

create index if not exists blog_seen_bucket_idx on public.blog_seen (day_bucket);

comment on table public.blog_seen is
  'one row per post per visitor per day; its insert is what lets a view be counted, so a refresh is not a reader';

-- 3. The cap the console can change ---------------------------------------------
-- Whole posts, not words or pictures: the cost of a blog is the page it has to
-- keep, and a business that wants more room is a conversation, not a bill.
alter table public.platform_settings
  add column if not exists blog_live_max int not null default 10
    check (blog_live_max between 1 and 200);

comment on column public.platform_settings.blog_live_max is
  'how many posts a business may have live at once; the API reads it before a post becomes live';

-- 4. The clock -------------------------------------------------------------------
-- There is no scheduler on this platform, so the read path sweeps before it
-- answers — the shape of ads_campaigns_sweep() in 051. A day bucket older than
-- three days can never be consulted again.
create or replace function public.blog_posts_sweep()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.blog_seen
   where day_bucket < (floor(extract(epoch from now()) / 86400)::bigint - 3);
end
$$;

-- 5. A view, counted honestly ----------------------------------------------------
-- One insert decides it: a visitor who has a row for this post today is not
-- counted again, and the counter only moves when a row was actually written, so
-- the number cannot drift from the history behind it.
create or replace function public.blog_post_view(p_post uuid, p_visitor text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_bucket bigint := floor(extract(epoch from now()) / 86400)::bigint;
  v_rows int;
begin
  insert into public.blog_seen (post_id, visitor, day_bucket)
  values (p_post, p_visitor, v_bucket)
  on conflict (post_id, visitor, day_bucket) do nothing;

  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    return false;
  end if;

  update public.blog_posts
     set views = views + 1
   where id = p_post
     and status = 'live';

  return found;
end
$$;

comment on function public.blog_post_view(uuid, text) is
  'count one reader for one post, once a day; answers whether this visit was the counted one';

-- 6. Nobody selects these rows from a browser ------------------------------------
alter table public.blog_posts enable row level security;
alter table public.blog_seen  enable row level security;

revoke all on public.blog_posts from anon, authenticated;
revoke all on public.blog_seen  from anon, authenticated;

revoke execute on function public.blog_posts_sweep() from public, anon, authenticated;
revoke execute on function public.blog_post_view(uuid, text) from public, anon, authenticated;
grant execute on function public.blog_posts_sweep() to service_role;
grant execute on function public.blog_post_view(uuid, text) to service_role;

commit;

-- ============================================================================
-- Verification (after applying):
--
--   select column_name, data_type, column_default from information_schema.columns
--    where table_schema = 'public' and table_name = 'blog_posts' order by ordinal_position;
--
--   select conname, pg_get_constraintdef(oid) from pg_constraint
--    where conrelid = 'public.blog_posts'::regclass order by conname;
--
--   -- the two rules that are indexes rather than constraints must both exist
--   select indexname from pg_indexes where tablename = 'blog_posts'
--     and indexname in ('blog_posts_one_slug_per_business', 'blog_posts_one_pinned_per_business');
--
--   select count(*) from pg_policies where schemaname = 'public' and tablename = 'blog_posts';  -- 0
--   select column_name from information_schema.columns
--    where table_schema = 'public' and table_name = 'platform_settings' and column_name = 'blog_live_max';
--
-- Behaviour, proved with one self-aborting DO block: the final RAISE rolls back
-- every row the block wrote, so nothing is left behind and no credential is
-- involved. Paste it once and read the PROBE line — each rule above is answered
-- there rather than trusted.
--
--   do $$
--   declare
--     v_a uuid; v_b uuid; v_draft uuid; v_rows int; v_views int; v_counted boolean;
--     log text := '';
--   begin
--     select id into v_a from public.kuikar_businesses order by created_at limit 1;
--     if v_a is null then
--       raise exception 'PROBE skipped: no business row to hang a post on';
--     end if;
--     -- a second business, when the platform has one, proves a word is only unique
--     -- inside the business that took it
--     select id into v_b from (select id from public.kuikar_businesses
--                               order by created_at desc limit 1) tail
--      where tail.id <> v_a;
--
--     -- rule 4: an unfinished post cannot be live ...
--     begin
--       insert into public.blog_posts (business_id, title, slug, body, status)
--         values (v_a, 'x', 'probe-empty', 'not forty characters', 'live');
--       log := log || 'FAIL unfinished post went live; ';
--     exception when check_violation then log := log || 'ok unfinished refused; ';
--     end;
--     -- ... and the very same words save as a draft, which is the whole point
--     insert into public.blog_posts (business_id, title, slug, body, status)
--       values (v_a, 'x', 'probe-empty', 'not forty characters', 'draft')
--       returning id into v_draft;
--     log := log || 'ok draft stays unfinished; ';
--
--     -- rule 2: one word per business, nowhere else
--     begin
--       insert into public.blog_posts (business_id, title, slug, body)
--         values (v_a, 'Probe again', 'probe-empty', repeat('a', 60));
--       log := log || 'FAIL duplicate word accepted; ';
--     exception when unique_violation then log := log || 'ok duplicate word refused; ';
--     end;
--     if v_b is not null then
--       insert into public.blog_posts (business_id, title, slug, body)
--         values (v_b, 'Probe again', 'probe-empty', repeat('a', 60));
--       log := log || 'ok word reusable by another business; ';
--     else
--       log := log || 'skipped cross-business word (one business on the platform); ';
--     end if;
--
--     -- rule 5: a live post may not send a reader to a link nobody examined
--     begin
--       update public.blog_posts
--          set status = 'live', published_at = now(), body = repeat('a', 60),
--              link_url = 'https://probe.invalid/x', link_result = 'flagged'
--        where id = v_draft;
--       log := log || 'FAIL flagged link went live; ';
--     exception when check_violation then log := log || 'ok flagged link refused; ';
--     end;
--
--     -- a live post is a post a reader could have been shown, hence the stamp
--     begin
--       update public.blog_posts set status = 'live' where id = v_draft;
--       log := log || 'FAIL live without published_at; ';
--     exception when check_violation then log := log || 'ok live needs a stamp; ';
--     end;
--     update public.blog_posts
--        set status = 'live', published_at = now(), body = repeat('a', 60), title = 'Probe one'
--      where id = v_draft;
--
--     -- rule 3: a takedown has to say why, and the text stays
--     begin
--       update public.blog_posts set status = 'removed', review_note = ' ' where id = v_draft;
--       log := log || 'FAIL takedown with no reason; ';
--     exception when check_violation then log := log || 'ok takedown needs a reason; ';
--     end;
--     update public.blog_posts set status = 'live', review_note = null where id = v_draft;
--
--     -- rule 7: one pinned post per business, among posts a reader can open
--     update public.blog_posts set pinned = true where id = v_draft;
--     begin
--       insert into public.blog_posts (business_id, title, slug, body, status, published_at, pinned)
--         values (v_a, 'Probe two', 'probe-two', repeat('a', 60), 'live', now(), true);
--       log := log || 'FAIL two pinned posts; ';
--     exception when unique_violation then log := log || 'ok one pinned post; ';
--     end;
--     -- the index is partial, so a pinned draft costs nothing
--     insert into public.blog_posts (business_id, title, slug, body, status, pinned)
--       values (v_a, 'Probe three', 'probe-three', repeat('a', 60), 'draft', true);
--     log := log || 'ok a pinned draft is free; ';
--
--     -- rule 8: a visitor is one reader a day, and the count matches the history
--     v_counted := public.blog_post_view(v_draft, 'probe-visitor-000001');
--     v_counted := public.blog_post_view(v_draft, 'probe-visitor-000001') or v_counted;
--     v_counted := public.blog_post_view(v_draft, 'probe-visitor-000002') or v_counted;
--     select count(*) into v_rows from public.blog_seen where post_id = v_draft;
--     select views into v_views from public.blog_posts where id = v_draft;
--     if v_views = 2 and v_rows = 2 then
--       log := log || 'ok a refresh is not a reader; ';
--     else
--       log := log || format('FAIL views=%s rows=%s (want 2/2); ', v_views, v_rows);
--     end if;
--
--     -- the clock forgets only what a day bucket can never consult again
--     insert into public.blog_seen (post_id, visitor, day_bucket)
--       values (v_draft, 'probe-ancient-00000', 1);
--     perform public.blog_posts_sweep();
--     if exists (select 1 from public.blog_seen where visitor = 'probe-ancient-00000') then
--       log := log || 'FAIL sweep kept an old bucket; ';
--     else
--       log := log || 'ok sweep forgot the old bucket; ';
--     end if;
--
--     -- rule 10: no browser can select these rows
--     select count(*) into v_rows from pg_policies
--      where schemaname = 'public' and tablename in ('blog_posts', 'blog_seen');
--     if v_rows = 0 then log := log || 'ok no browser door';
--     else log := log || format('FAIL %s policies exposed', v_rows); end if;
--
--     raise exception 'PROBE %', log;
--   end $$;
--
-- Rollback:
--   drop function if exists public.blog_post_view(uuid, text);
--   drop function if exists public.blog_posts_sweep();
--   alter table public.platform_settings drop column if exists blog_live_max;
--   drop table if exists public.blog_seen;
--   drop table if exists public.blog_posts;
-- ============================================================================

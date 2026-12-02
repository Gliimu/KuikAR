-- 016_email_namespaces.sql
-- The made-up login handles stop naming the old product.
--
--   staff    tosin@ramsypos.app          ->  tosin@pos.kuikar.com
--   shops    boltstore.bola@kuikarvendor.app  ->  boltstore.bola@shop.kuikar.com
--   copy     support@ramsypos.app        ->  support@kuikar.com
--
-- The login strings are handles, not mailboxes: neither pos.kuikar.com nor
-- shop.kuikar.com has an MX record, so nothing can be delivered there and no
-- real inbox is shadowed. Supabase only needs something email-shaped to key an
-- account on, and the login forms never show this value — they take a business
-- name or code plus a username.
--
-- RUN THIS IN THE SAME WINDOW AS THE DEPLOY that carries the new domains (see
-- docs/schema.md, migration 17). A browser building @pos.kuikar.com cannot open
-- an account still stored as @ramsypos.app, and the reverse is also true.
-- Sessions that are already signed in keep working either way, because the app
-- authenticates by user id, not by this string — so the gap only affects
-- someone signing in fresh. Do it when the shops are closed.
--
-- Applied in production on 2026-12-03, when the table held two accounts and no
-- row was left on either old domain.

-- Pre-flight. Only a genuine clash is fatal: a legacy account whose new address
-- is already taken would fail on the unique index halfway through. Renaming an
-- empty set is fine, which keeps this file safe to run again after it has
-- already done its job.
do $$
begin
  if exists (
    select 1 from auth.users legacy
     where legacy.email like '%@ramsypos.app'
       and exists (select 1 from auth.users taken
                    where lower(taken.email) =
                          lower(replace(legacy.email, '@ramsypos.app', '@pos.kuikar.com')))
  ) then
    raise exception 'A staff account already exists at the new address of a legacy one. '
                    'Delete or merge the pair, then run this file again.';
  end if;

  if exists (
    select 1 from auth.users legacy
     where legacy.email like '%@kuikarvendor.app'
       and exists (select 1 from auth.users taken
                    where lower(taken.email) =
                          lower(replace(legacy.email, '@kuikarvendor.app', '@shop.kuikar.com')))
  ) then
    raise exception 'A shop account already exists at the new address of a legacy one. '
                    'Delete or merge the pair, then run this file again.';
  end if;
end $$;

begin;

-- Staff. profiles.email is a copy the auth trigger took when the row was
-- created, and the trigger only fires on insert — so the copy moves here, by
-- hand, or the Team page and profile cards go on showing the old address.
update auth.users
   set email = replace(email, '@ramsypos.app', '@pos.kuikar.com')
 where email like '%@ramsypos.app';

update public.profiles
   set email = replace(email, '@ramsypos.app', '@pos.kuikar.com')
 where email like '%@ramsypos.app';

-- Shops. There is no profiles row for a marketplace account, so auth.users is
-- the whole story.
update auth.users
   set email = replace(email, '@kuikarvendor.app', '@shop.kuikar.com')
 where email like '%@kuikarvendor.app';

-- The address the Terms, Privacy and Support pages tell people to write to.
-- Only pages actually seeded by 006 are touched; a page rewritten in the
-- console keeps whatever its author wrote.
update public.platform_pages
   set content = replace(content, 'support@ramsypos.app', 'support@kuikar.com'),
       updated_at = now()
 where content like '%support@ramsypos.app%';

commit;

-- What to expect: the two "left behind" rows read 0, and every staff account
-- you can name appears under the new address.
select 'staff logins now' as what, count(*) from auth.users
 where email like '%@pos.kuikar.com'
union all
select 'staff logins left behind', count(*) from auth.users
 where email like '%@ramsypos.app'
union all
select 'profiles still showing the old address', count(*) from public.profiles
 where email like '%@ramsypos.app'
union all
select 'shop logins now', count(*) from auth.users
 where email like '%@shop.kuikar.com'
union all
select 'shop logins left behind', count(*) from auth.users
 where email like '%@kuikarvendor.app'
union all
select 'pages still naming ramsypos', count(*) from public.platform_pages
 where content ilike '%ramsypos%';

-- To undo it, run these in the same order and deploy the previous code:
--
--   update auth.users    set email = replace(email, '@pos.kuikar.com', '@ramsypos.app')
--     where email like '%@pos.kuikar.com';
--   update public.profiles set email = replace(email, '@pos.kuikar.com', '@ramsypos.app')
--     where email like '%@pos.kuikar.com';
--   update auth.users    set email = replace(email, '@shop.kuikar.com', '@kuikarvendor.app')
--     where email like '%@shop.kuikar.com';
--   update public.platform_pages set content = replace(content, 'support@kuikar.com', 'support@ramsypos.app')
--     where content like '%support@kuikar.com%';

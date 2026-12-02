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

-- Pre-flight. The rename must not land on an address something already uses,
-- so stop instead of failing on the unique constraint halfway through.
do $$
begin
  if exists (
    select 1 from auth.users
     where email like '%@pos.kuikar.com' or email like '%@shop.kuikar.com'
  ) then
    raise exception
      'Accounts already exist at @pos.kuikar.com or @shop.kuikar.com. '
      'Delete or rename them first, then run this file again.';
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

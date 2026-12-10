-- 031_profile_organization_repair.sql
-- Every login gets a profile from the auth trigger, but the trigger only knew
-- what the creating request put in user_metadata. Business logins carry their
-- organization there; copy it so a profile is never born without a business.
-- The follow-up write in the app is a safety net, not the only source.
begin;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
as $function$
begin
  insert into public.profiles (id, full_name, email, role, category, organization_id)
  values (
    new.id,
    new.raw_user_meta_data->>'full_name',
    new.email,
    new.raw_user_meta_data->>'role',
    new.raw_user_meta_data->>'category',
    nullif(new.raw_user_meta_data->>'organization_id', '')::uuid
  );
  return new;
end;
$function$;

-- Heal till logins created while the profiles table was missing a column: the
-- trigger's row survived, the follow-up write that adds the organization did
-- not, and row-level security then hid the member's own profile. The till
-- namespace is <business slug>.<username>@pos.kuikar.com.
update public.profiles p
set organization_id = o.id
from auth.users u
join public.organizations o
  on o.slug = split_part(split_part(u.email, '@', 1), '.', 1)
where p.id = u.id
  and p.organization_id is null
  and split_part(u.email, '@', 2) = 'pos.kuikar.com'
  and split_part(u.email, '@', 1) like '%.%';

commit;

-- ============================================================================
-- 003_org_storage.sql
-- Org-scoped storage for product images.
--
-- Uploads must live under org/<organization_id>/... ; any other path is
-- rejected for authenticated clients. Existing files at the bucket root stay
-- readable (the bucket is public) and keep working.
--
-- RUN ONLY AFTER the org-aware frontend is deployed: the previous frontend
-- uploaded to the bucket root, which these policies reject.
-- ============================================================================

begin;

-- Snapshot and drop existing policies that mention the item_images bucket.
insert into public._migration_policy_backup (tablename, policyname, cmd, roles, qual, with_check)
select tablename, policyname, cmd, roles, qual, with_check
from pg_policies
where schemaname = 'storage'
  and tablename = 'objects'
  and (qual ilike '%item_images%' or with_check ilike '%item_images%');

do $$
declare p record;
begin
  for p in
    select policyname
    from pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and (qual ilike '%item_images%' or with_check ilike '%item_images%')
  loop
    execute format('drop policy %I on storage.objects', p.policyname);
  end loop;
end $$;

create policy item_images_insert_org on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'item_images'
    and (storage.foldername(name))[1] = 'org'
    and (storage.foldername(name))[2] = public.current_org_id()::text
  );

create policy item_images_update_org on storage.objects
  for update to authenticated
  using (
    bucket_id = 'item_images'
    and (storage.foldername(name))[1] = 'org'
    and (storage.foldername(name))[2] = public.current_org_id()::text
  )
  with check (
    bucket_id = 'item_images'
    and (storage.foldername(name))[1] = 'org'
    and (storage.foldername(name))[2] = public.current_org_id()::text
  );

create policy item_images_delete_org on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'item_images'
    and (storage.foldername(name))[1] = 'org'
    and (storage.foldername(name))[2] = public.current_org_id()::text
  );

commit;

-- Verification:
--   select policyname, cmd from pg_policies
--   where schemaname = 'storage' and tablename = 'objects' order by 1;
-- 033_drop_usage_notices.sql
-- The platform console can no longer write a notice onto a business's Usage page,
-- so the notices that were already sent are removed.
--
-- Only pure notices are deleted. Every reply written from a support thread goes
-- through /api/support/messages, which always records a sender_name, so a platform
-- row with no sender_name could only have come from the console's old "Message"
-- button. Live conversations between a business and KuikAR stay untouched.

begin;

delete from public.platform_messages
where sender_role = 'platform'
  and sender_name is null;

commit;

-- After running it, this should answer 0:
--   select count(*) from public.platform_messages
--   where sender_role = 'platform' and sender_name is null;

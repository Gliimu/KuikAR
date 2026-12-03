-- 017_demo_listing_photos.sql
-- Pictures for the two demo shops only.
--
-- Real sellers add photos from their own dashboard, and those files go into the
-- item_images bucket under market/<vendor id>/ (see 015, section 8). The demo
-- shops were created as data rather than through a dashboard session, so their
-- pictures ship with the site instead and the listings point at the static path.
-- Nothing here touches the bucket, and deleting these rows' images again is just
-- setting them back to '[]'.
--
-- Run any time after the batch that carries pos-system/frontend/market/img/listings/
-- reaches shop.kuikar.com — a listing whose file is not deployed yet simply shows
-- the shop's initials, which is what it does today.

begin;

update marketplace_listings set images = '["/market/img/listings/buckets-basins.jpg"]'::jsonb
 where id = '94c21e22-31a4-40f0-adfd-805b20fe2a2d';

update marketplace_listings set images = '["/market/img/listings/mixed-carton.jpg"]'::jsonb
 where id = 'df6bd1b6-cb32-423b-aaa6-b72afc517fce';

update marketplace_listings set images = '["/market/img/listings/chargers-cables.jpg"]'::jsonb
 where id = '8fa226c0-8ea2-4a07-8c5f-9499bfdb9417';

update marketplace_listings set images = '["/market/img/listings/table-fan.jpg"]'::jsonb
 where id = '9755af85-f05f-4af7-b208-c36ca3c3c9c5';

update marketplace_listings set images = '["/market/img/listings/baby-clothes.jpg"]'::jsonb
 where id = 'd94faee3-6f6d-4e06-864a-e271eb44a1da';

update marketplace_listings set images = '["/market/img/listings/keke-delivery.jpg"]'::jsonb
 where id = '58a427c9-3ee0-498e-acd4-70fc1698a63f';

update marketplace_listings set images = '["/market/img/listings/office-chairs.jpg"]'::jsonb
 where id = 'ad06ab51-3b69-42fb-aaa1-3040cc66dd45';

update marketplace_listings set images = '["/market/img/listings/fridge.jpg"]'::jsonb
 where id = 'b60b2d9a-0413-4d56-bd36-91c267551862';

update marketplace_listings set images = '["/market/img/listings/snacks-lot.jpg"]'::jsonb
 where id = 'ca02178e-f5f5-4ab8-9230-e21002a7d1a1';

update marketplace_listings set images = '["/market/img/listings/wigs.jpg"]'::jsonb
 where id = '76548cad-3057-4924-8ee5-259a8723c663';

update marketplace_listings set images = '["/market/img/listings/slippers-bags.jpg"]'::jsonb
 where id = '3a1097df-cac8-4d6b-9961-69c47d55d474';

update marketplace_listings set images = '["/market/img/listings/toys-carton.jpg"]'::jsonb
 where id = '209486f5-0bef-49e2-998b-a0d223e0ecf1';

update marketplace_listings set images = '["/market/img/listings/tailoring.jpg"]'::jsonb
 where id = 'ac20626e-202a-4f6d-a804-311391c7da90';

update marketplace_listings set images = '["/market/img/listings/welder.jpg"]'::jsonb
 where id = 'a4b4130c-4318-46bb-98b8-c7ba9d94b37d';

commit;

-- Undo:
--   update marketplace_listings set images = '[]'::jsonb
--    where id in (
--      '94c21e22-31a4-40f0-adfd-805b20fe2a2d','df6bd1b6-cb32-423b-aaa6-b72afc517fce',
--      '8fa226c0-8ea2-4a07-8c5f-9499bfdb9417','9755af85-f05f-4af7-b208-c36ca3c3c9c5',
--      'd94faee3-6f6d-4e06-864a-e271eb44a1da','58a427c9-3ee0-498e-acd4-70fc1698a63f',
--      'ad06ab51-3b69-42fb-aaa1-3040cc66dd45','b60b2d9a-0413-4d56-bd36-91c267551862',
--      'ca02178e-f5f5-4ab8-9230-e21002a7d1a1','76548cad-3057-4924-8ee5-259a8723c663',
--      '3a1097df-cac8-4d6b-9961-69c47d55d474','209486f5-0bef-49e2-998b-a0d223e0ecf1',
--      'ac20626e-202a-4f6d-a804-311391c7da90','a4b4130c-4318-46bb-98b8-c7ba9d94b37d');

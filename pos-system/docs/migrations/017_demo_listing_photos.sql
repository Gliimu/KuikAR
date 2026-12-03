-- 017_demo_listing_photos.sql
-- Pictures for the two demo shops only.
--
-- Real sellers add photos from their own dashboard, and those files go into the
-- item_images bucket under market/<vendor id>/ (see 015, section 8). The demo
-- shops were created as data rather than through a dashboard session, so their
-- pictures ship with the site instead and the listings point at the static path.
-- Nothing here touches the bucket.
--
-- Run any time after the batch that carries pos-system/frontend/market/img/listings/
-- reaches shop.kuikar.com — a listing whose file is not deployed yet simply shows
-- the shop's initials, which is what it does today.

update marketplace_listings l
   set images = ('["' || v.path || '"]')::jsonb
  from (values
    ('94c21e22-31a4-40f0-adfd-805b20fe2a2d', '/market/img/listings/buckets-basins.jpg'),
    ('df6bd1b6-cb32-423b-aaa6-b72afc517fce', '/market/img/listings/mixed-carton.jpg'),
    ('8fa226c0-8ea2-4a07-8c5f-9499bfdb9417', '/market/img/listings/chargers-cables.jpg'),
    ('9755af85-f05f-4af7-b208-c36ca3c3c9c5', '/market/img/listings/table-fan.jpg'),
    ('d94faee3-6f6d-4e06-864a-e271eb44a1da', '/market/img/listings/baby-clothes.jpg'),
    ('58a427c9-3ee0-498e-acd4-70fc1698a63f', '/market/img/listings/keke-delivery.jpg'),
    ('ad06ab51-3b69-42fb-aaa1-3040cc66dd45', '/market/img/listings/office-chairs.jpg'),
    ('b60b2d9a-0413-4d56-bd36-91c267551862', '/market/img/listings/fridge.jpg'),
    ('ca02178e-f5f5-4ab8-9230-e21002a7d1a1', '/market/img/listings/snacks-lot.jpg'),
    ('76548cad-3057-4924-8ee5-259a8723c663', '/market/img/listings/wigs.jpg'),
    ('3a1097df-cac8-4d6b-9961-69c47d55d474', '/market/img/listings/slippers-bags.jpg'),
    ('209486f5-0bef-49e2-998b-a0d223e0ecf1', '/market/img/listings/toys-carton.jpg'),
    ('ac20626e-202a-4f6d-a804-311391c7da90', '/market/img/listings/tailoring.jpg'),
    ('a4b4130c-4318-46bb-98b8-c7ba9d94b37d', '/market/img/listings/welder.jpg')
  ) as v(id, path)
 where l.id = v.id::uuid;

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

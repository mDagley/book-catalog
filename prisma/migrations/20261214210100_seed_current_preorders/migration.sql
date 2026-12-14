-- The owner's preorders at the time preorder tracking was added (from her
-- spec, Dec 14, 2026), loaded once by `prisma migrate deploy` on the first
-- start after this ships. Each is linked to a TBR row with the same title
-- when one exists, so the TBR page shows it as already flagged. Fixed ids
-- and ON CONFLICT DO NOTHING keep this from ever adding a second copy.

INSERT INTO "Preorder" (
  "id", "title", "author", "status", "store", "orderNumber", "orderDate",
  "releaseDate", "priceCents", "format", "notes", "tbrItemId", "updatedAt"
)
VALUES (
  'seed_preorder_vampire_aisle_6_1',
  'Vampire on Aisle 6 #1 (of 3)',
  'Zoe Thorogood',
  'ORDERED',
  'Third Eye Comics',
  '1213004',
  DATE '2026-11-20',
  DATE '2026-12-23',
  899,
  'COMIC_ISSUE',
  'Cover A',
  (SELECT "id" FROM "GoodreadsTbrItem"
    WHERE lower("title") IN (lower('Vampire on Aisle 6 #1 (of 3)'), lower('Vampire on Aisle 6 #1'))
    ORDER BY "id" LIMIT 1),
  CURRENT_TIMESTAMP
)
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "Preorder" (
  "id", "title", "author", "status", "releaseDate", "notes", "tbrItemId", "updatedAt"
)
VALUES (
  'seed_preorder_the_fix_is_in',
  'The Fix Is In',
  'Stephanie Huszar',
  'CANDIDATE',
  DATE '2027-07-20',
  'Publisher: William Morrow',
  (SELECT "id" FROM "GoodreadsTbrItem"
    WHERE lower("title") = lower('The Fix Is In')
    ORDER BY "id" LIMIT 1),
  CURRENT_TIMESTAMP
)
ON CONFLICT ("id") DO NOTHING;

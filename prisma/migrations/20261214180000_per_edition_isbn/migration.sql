-- Each copy (edition) can keep its own ISBN. Book."isbn" is kept as the
-- book's main ISBN and nothing is removed from it.

-- AlterTable
ALTER TABLE "PhysicalCopy" ADD COLUMN "isbn" TEXT;
ALTER TABLE "EbookCopy" ADD COLUMN "isbn" TEXT;
ALTER TABLE "AudiobookCopy" ADD COLUMN "isbn" TEXT;

-- CreateIndex
CREATE INDEX "PhysicalCopy_isbn_idx" ON "PhysicalCopy"("isbn");
CREATE INDEX "EbookCopy_isbn_idx" ON "EbookCopy"("isbn");
CREATE INDEX "AudiobookCopy_isbn_idx" ON "AudiobookCopy"("isbn");

-- Backfill: when a book with an ISBN has exactly one copy of any kind, that
-- ISBN can only belong to that copy, so it is copied onto it. A book with
-- several copies keeps its ISBN on the book only, since there's no way to
-- tell which copy it describes; the Audiobookshelf sync fills in ebook and
-- audiobook ISBNs from its own metadata on its next run. Book."isbn" is
-- left in place in every case.
WITH copy_counts AS (
  SELECT b."id", b."isbn",
    (SELECT COUNT(*) FROM "PhysicalCopy" p WHERE p."bookId" = b."id")
    + (SELECT COUNT(*) FROM "EbookCopy" e WHERE e."bookId" = b."id")
    + (SELECT COUNT(*) FROM "AudiobookCopy" a WHERE a."bookId" = b."id") AS total
  FROM "Book" b
  WHERE b."isbn" IS NOT NULL
)
UPDATE "PhysicalCopy" p SET "isbn" = c."isbn"
FROM copy_counts c
WHERE p."bookId" = c."id" AND c."total" = 1;

WITH copy_counts AS (
  SELECT b."id", b."isbn",
    (SELECT COUNT(*) FROM "PhysicalCopy" p WHERE p."bookId" = b."id")
    + (SELECT COUNT(*) FROM "EbookCopy" e WHERE e."bookId" = b."id")
    + (SELECT COUNT(*) FROM "AudiobookCopy" a WHERE a."bookId" = b."id") AS total
  FROM "Book" b
  WHERE b."isbn" IS NOT NULL
)
UPDATE "EbookCopy" e SET "isbn" = c."isbn"
FROM copy_counts c
WHERE e."bookId" = c."id" AND c."total" = 1;

WITH copy_counts AS (
  SELECT b."id", b."isbn",
    (SELECT COUNT(*) FROM "PhysicalCopy" p WHERE p."bookId" = b."id")
    + (SELECT COUNT(*) FROM "EbookCopy" e WHERE e."bookId" = b."id")
    + (SELECT COUNT(*) FROM "AudiobookCopy" a WHERE a."bookId" = b."id") AS total
  FROM "Book" b
  WHERE b."isbn" IS NOT NULL
)
UPDATE "AudiobookCopy" a SET "isbn" = c."isbn"
FROM copy_counts c
WHERE a."bookId" = c."id" AND c."total" = 1;

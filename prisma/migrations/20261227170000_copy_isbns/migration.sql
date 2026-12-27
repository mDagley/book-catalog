-- Issue #137: each copy (print, ebook, audiobook) carries its own format's
-- ISBN. Copy rows already have an "isbn" column (20261214180000); this
-- migration moves each book-level ISBN onto its copy where that's clear and
-- records which books need a look. It only copies values and fills an empty
-- copy ISBN: no ISBN is removed or overwritten anywhere, and Book."isbn" is
-- left exactly as it is.

-- AlterTable
ALTER TABLE "Book" ADD COLUMN "isbnReview" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- ISBNs are compared by their ISBN-13 form, so an ISBN-10 and the ISBN-13 it
-- stands for count as the same ISBN (isbnKey in src/lib/isbn.ts). Dropped at
-- the end of this migration.
CREATE FUNCTION "isbn137_key"(raw TEXT) RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN upper(raw) ~ '^[0-9]{9}[0-9X]$' THEN (
      SELECT c.core || ((10 - (SUM(substr(c.core, i, 1)::int * CASE WHEN i % 2 = 1 THEN 1 ELSE 3 END) % 10)) % 10)::text
      FROM (SELECT '978' || substr(raw, 1, 9) AS core) c, generate_series(1, 12) AS i
      GROUP BY c.core)
    ELSE upper(raw)
  END
$$;

-- Move: a book-level ISBN that's on none of the book's copies goes onto the
-- book's one print copy with no ISBN, when every ebook and audiobook copy of
-- that book already has an ISBN of its own. Those come from Audiobookshelf's
-- own metadata for that edition, so the book-level ISBN can't be theirs, and
-- the blank print copy is the only copy it can describe. Any other case (no
-- blank print copy, several, or a blank ebook/audiobook copy) is left alone
-- and flagged "unplaced" below. Same rule as placeBookIsbn in
-- src/lib/isbnReview.ts.
WITH placeable AS (
  SELECT b."id", b."isbn"
  FROM "Book" b
  WHERE COALESCE(b."isbn", '') <> ''
    AND NOT EXISTS (SELECT 1 FROM "PhysicalCopy" p WHERE p."bookId" = b."id" AND "isbn137_key"(p."isbn") = "isbn137_key"(b."isbn"))
    AND NOT EXISTS (SELECT 1 FROM "EbookCopy" e WHERE e."bookId" = b."id" AND "isbn137_key"(e."isbn") = "isbn137_key"(b."isbn"))
    AND NOT EXISTS (SELECT 1 FROM "AudiobookCopy" a WHERE a."bookId" = b."id" AND "isbn137_key"(a."isbn") = "isbn137_key"(b."isbn"))
    AND (SELECT COUNT(*) FROM "PhysicalCopy" p WHERE p."bookId" = b."id" AND COALESCE(p."isbn", '') = '') = 1
    AND NOT EXISTS (SELECT 1 FROM "EbookCopy" e WHERE e."bookId" = b."id" AND COALESCE(e."isbn", '') = '')
    AND NOT EXISTS (SELECT 1 FROM "AudiobookCopy" a WHERE a."bookId" = b."id" AND COALESCE(a."isbn", '') = '')
)
UPDATE "PhysicalCopy" p SET "isbn" = pl."isbn"
FROM placeable pl
WHERE p."bookId" = pl."id" AND COALESCE(p."isbn", '') = '';

-- Review flags, worked out the same way as isbnReviewReasons in
-- src/lib/isbnReview.ts (the app keeps them up to date from here on).
UPDATE "Book" b SET "isbnReview" = ARRAY_REMOVE(ARRAY[
  CASE WHEN COALESCE(b."isbn", '') <> ''
        AND NOT EXISTS (SELECT 1 FROM "PhysicalCopy" p WHERE p."bookId" = b."id" AND "isbn137_key"(p."isbn") = "isbn137_key"(b."isbn"))
        AND NOT EXISTS (SELECT 1 FROM "EbookCopy" e WHERE e."bookId" = b."id" AND "isbn137_key"(e."isbn") = "isbn137_key"(b."isbn"))
        AND NOT EXISTS (SELECT 1 FROM "AudiobookCopy" a WHERE a."bookId" = b."id" AND "isbn137_key"(a."isbn") = "isbn137_key"(b."isbn"))
        AND (EXISTS (SELECT 1 FROM "PhysicalCopy" p WHERE p."bookId" = b."id")
          OR EXISTS (SELECT 1 FROM "EbookCopy" e WHERE e."bookId" = b."id")
          OR EXISTS (SELECT 1 FROM "AudiobookCopy" a WHERE a."bookId" = b."id"))
    THEN 'unplaced' END,
  CASE WHEN EXISTS (
      SELECT 1 FROM "PhysicalCopy" p JOIN "AudiobookCopy" a ON a."bookId" = p."bookId" AND "isbn137_key"(a."isbn") = "isbn137_key"(p."isbn")
      WHERE p."bookId" = b."id" AND COALESCE(p."isbn", '') <> '')
    THEN 'print_has_audiobook_isbn' END,
  CASE WHEN EXISTS (
      SELECT 1 FROM "PhysicalCopy" p JOIN "EbookCopy" e ON e."bookId" = p."bookId" AND "isbn137_key"(e."isbn") = "isbn137_key"(p."isbn")
      WHERE p."bookId" = b."id" AND COALESCE(p."isbn", '') <> '')
    THEN 'print_has_ebook_isbn' END
], NULL);

DROP FUNCTION "isbn137_key"(TEXT);

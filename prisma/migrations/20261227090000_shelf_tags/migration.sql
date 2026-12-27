-- Tags set by hand, such as whose book it is (issue #116). Additive only.
ALTER TABLE "Book" ADD COLUMN "shelfTags" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "GoodreadsTbrItem" ADD COLUMN "shelfTags" TEXT[] DEFAULT ARRAY[]::TEXT[];

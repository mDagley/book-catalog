-- The title-and-author cover search (issue #125) records which books it has
-- looked at, so each run moves on. Additive only.
ALTER TABLE "PhysicalCopy" ADD COLUMN "coverSearchedAt" TIMESTAMP(3);
ALTER TABLE "PhysicalCopy" ADD COLUMN "coverSearchResult" TEXT;
ALTER TABLE "GoodreadsTbrItem" ADD COLUMN "coverSearchedAt" TIMESTAMP(3);
ALTER TABLE "GoodreadsTbrItem" ADD COLUMN "coverSearchResult" TEXT;

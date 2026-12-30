-- Covers saved by hand are marked (issue #176), so the print cover lookup
-- never puts another cover in front of one. Additive only.
ALTER TABLE "PhysicalCopy" ADD COLUMN "coverSetByHand" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "EbookCopy" ADD COLUMN "coverSetByHand" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "AudiobookCopy" ADD COLUMN "coverSetByHand" BOOLEAN NOT NULL DEFAULT false;

-- Audiobookshelf only fetches a cover for an ebook or audiobook copy whose
-- coverCheckedAt is empty, and always fills coverCheckedAt when it does. So
-- one of these copies with a cover and no coverCheckedAt got its cover by
-- hand. (A hand pick that replaced an Audiobookshelf cover keeps the old
-- coverCheckedAt; the lookup spots those by the file's date, see
-- src/lib/coverHand.ts.)
UPDATE "EbookCopy" SET "coverSetByHand" = true
  WHERE "coverImagePath" IS NOT NULL AND "coverCheckedAt" IS NULL;
UPDATE "AudiobookCopy" SET "coverSetByHand" = true
  WHERE "coverImagePath" IS NOT NULL AND "coverCheckedAt" IS NULL;

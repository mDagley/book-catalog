-- AlterTable
ALTER TABLE "PhysicalCopy" ADD COLUMN "coverCheckedAt" TIMESTAMP(3),
ADD COLUMN "coverCheckedIsbn" TEXT,
ADD COLUMN "coverFetchFailureReason" TEXT;

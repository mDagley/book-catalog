-- AlterTable
ALTER TABLE "PhysicalCopy" ADD COLUMN "coverCheckedAt" TIMESTAMP(3),
ADD COLUMN "coverFetchFailureReason" TEXT;

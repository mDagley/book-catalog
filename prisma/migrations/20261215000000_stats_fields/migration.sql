-- New hand-set read statuses. ADD VALUE only appends to the enum; no existing
-- row changes.
ALTER TYPE "ReadStatus" ADD VALUE 'DID_NOT_FINISH';
ALTER TYPE "ReadStatus" ADD VALUE 'ON_HOLD';

-- CreateEnum
CREATE TYPE "TbrPriority" AS ENUM ('HIGH', 'MEDIUM', 'LOW');

-- New, empty columns. Nothing already stored is changed.
ALTER TABLE "Book" ADD COLUMN "finishedOn" DATE;
ALTER TABLE "Book" ADD COLUMN "genre" TEXT;
ALTER TABLE "Book" ADD COLUMN "language" TEXT;
ALTER TABLE "AudiobookCopy" ADD COLUMN "durationSeconds" DOUBLE PRECISION;
ALTER TABLE "GoodreadsTbrItem" ADD COLUMN "priority" "TbrPriority";

-- CreateEnum
CREATE TYPE "TbrSource" AS ENUM ('GOODREADS', 'MANUAL');

-- AlterTable
ALTER TABLE "GoodreadsTbrItem" ADD COLUMN     "source" "TbrSource" NOT NULL DEFAULT 'GOODREADS';

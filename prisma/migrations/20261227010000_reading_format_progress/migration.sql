-- CreateEnum
CREATE TYPE "ProgressFormat" AS ENUM ('PRINT', 'EBOOK', 'AUDIOBOOK');

-- CreateEnum
CREATE TYPE "ProgressUnit" AS ENUM ('PAGES', 'PERCENT', 'MINUTES');

-- CreateTable
CREATE TABLE "ReadingProgress" (
    "id" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "format" "ProgressFormat" NOT NULL,
    "unit" "ProgressUnit" NOT NULL,
    "position" DOUBLE PRECISION NOT NULL,
    "total" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReadingProgress_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ReadingProgress_entryId_format_key" ON "ReadingProgress"("entryId", "format");

-- AddForeignKey
ALTER TABLE "ReadingProgress" ADD CONSTRAINT "ReadingProgress_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "ReadingEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateEnum
CREATE TYPE "ReadingSource" AS ENUM ('LIBRARY', 'BORROWED', 'OWNED', 'OTHER');

-- CreateTable
CREATE TABLE "ReadingEntry" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "author" TEXT,
    "status" "ReadStatus" NOT NULL DEFAULT 'TO_READ',
    "rating" INTEGER,
    "source" "ReadingSource",
    "finishedOn" DATE,
    "notes" TEXT,
    "bookId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReadingEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ReadingEntry_status_updatedAt_idx" ON "ReadingEntry"("status", "updatedAt");

-- CreateIndex
CREATE INDEX "ReadingEntry_bookId_idx" ON "ReadingEntry"("bookId");

-- AddForeignKey
ALTER TABLE "ReadingEntry" ADD CONSTRAINT "ReadingEntry_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "Book"("id") ON DELETE SET NULL ON UPDATE CASCADE;

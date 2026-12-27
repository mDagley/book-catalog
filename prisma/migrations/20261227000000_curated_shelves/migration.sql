-- CreateEnum
CREATE TYPE "CuratedShelfKind" AS ENUM ('SEASONAL', 'SHORT_LIST');

-- CreateEnum
CREATE TYPE "ShelfSeason" AS ENUM ('SPRING', 'SUMMER', 'AUTUMN', 'WINTER');

-- CreateTable
CREATE TABLE "CuratedShelf" (
    "id" TEXT NOT NULL,
    "kind" "CuratedShelfKind" NOT NULL DEFAULT 'SEASONAL',
    "name" TEXT NOT NULL,
    "description" TEXT,
    "season" "ShelfSeason",
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CuratedShelf_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CuratedShelfItem" (
    "id" TEXT NOT NULL,
    "shelfId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "author" TEXT,
    "position" INTEGER NOT NULL,
    "bookId" TEXT,
    "tbrItemId" TEXT,
    "readingEntryId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CuratedShelfItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CuratedShelf_kind_idx" ON "CuratedShelf"("kind");

-- CreateIndex
CREATE INDEX "CuratedShelfItem_shelfId_position_idx" ON "CuratedShelfItem"("shelfId", "position");

-- CreateIndex
CREATE INDEX "CuratedShelfItem_bookId_idx" ON "CuratedShelfItem"("bookId");

-- CreateIndex
CREATE INDEX "CuratedShelfItem_tbrItemId_idx" ON "CuratedShelfItem"("tbrItemId");

-- CreateIndex
CREATE INDEX "CuratedShelfItem_readingEntryId_idx" ON "CuratedShelfItem"("readingEntryId");

-- CreateIndex
CREATE UNIQUE INDEX "CuratedShelfItem_shelfId_bookId_key" ON "CuratedShelfItem"("shelfId", "bookId");

-- CreateIndex
CREATE UNIQUE INDEX "CuratedShelfItem_shelfId_tbrItemId_key" ON "CuratedShelfItem"("shelfId", "tbrItemId");

-- CreateIndex
CREATE UNIQUE INDEX "CuratedShelfItem_shelfId_readingEntryId_key" ON "CuratedShelfItem"("shelfId", "readingEntryId");

-- AddForeignKey
ALTER TABLE "CuratedShelfItem" ADD CONSTRAINT "CuratedShelfItem_shelfId_fkey" FOREIGN KEY ("shelfId") REFERENCES "CuratedShelf"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CuratedShelfItem" ADD CONSTRAINT "CuratedShelfItem_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "Book"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CuratedShelfItem" ADD CONSTRAINT "CuratedShelfItem_tbrItemId_fkey" FOREIGN KEY ("tbrItemId") REFERENCES "GoodreadsTbrItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CuratedShelfItem" ADD CONSTRAINT "CuratedShelfItem_readingEntryId_fkey" FOREIGN KEY ("readingEntryId") REFERENCES "ReadingEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- The one short list ("up next"), so it exists from the start. Never deleted.
INSERT INTO "CuratedShelf" ("id", "kind", "name", "updatedAt")
VALUES ('short-list', 'SHORT_LIST', 'Up next', CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;

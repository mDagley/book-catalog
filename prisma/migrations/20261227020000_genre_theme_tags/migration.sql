-- AlterTable
ALTER TABLE "Book" ADD COLUMN     "tagsManual" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "themes" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "GoodreadsTbrItem" ADD COLUMN     "genre" TEXT,
ADD COLUMN     "themes" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "ReadingEntry" ADD COLUMN     "genre" TEXT,
ADD COLUMN     "themes" TEXT[] DEFAULT ARRAY[]::TEXT[];


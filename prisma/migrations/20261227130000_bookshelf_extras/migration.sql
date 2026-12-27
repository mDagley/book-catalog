-- Bookshelf extras (issue #107 follow-up): the twelve fixed decor spots give
-- way to decor scattered by a saved seed, with a backdrop, an amount of
-- decor, label plaques, flat stacks and a list of built-in pieces taken off
-- the shelf.
ALTER TABLE "BookshelfDecor" DROP COLUMN "spots",
ADD COLUMN     "backdrop" TEXT NOT NULL DEFAULT 'light',
ADD COLUMN     "density" TEXT NOT NULL DEFAULT 'some',
ADD COLUMN     "labels" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "stacks" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "hiddenPieces" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "seed" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "DecorAsset" (
    "id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "onShelf" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DecorAsset_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DecorAsset_filename_key" ON "DecorAsset"("filename");

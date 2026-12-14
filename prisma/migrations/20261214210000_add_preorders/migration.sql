-- CreateEnum
CREATE TYPE "PreorderStatus" AS ENUM ('CANDIDATE', 'ORDERED', 'SHIPPED', 'RECEIVED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PreorderFormat" AS ENUM ('HARDCOVER', 'PAPERBACK', 'MASS_MARKET', 'COMIC_ISSUE', 'OTHER');

-- CreateTable
CREATE TABLE "Preorder" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "author" TEXT,
    "isbn" TEXT,
    "status" "PreorderStatus" NOT NULL DEFAULT 'CANDIDATE',
    "store" TEXT,
    "orderNumber" TEXT,
    "orderDate" DATE,
    "releaseDate" DATE,
    "priceCents" INTEGER,
    "format" "PreorderFormat",
    "notes" TEXT,
    "bookId" TEXT,
    "tbrItemId" TEXT,
    "receivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Preorder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Preorder_status_releaseDate_idx" ON "Preorder"("status", "releaseDate");

-- CreateIndex
CREATE INDEX "Preorder_bookId_idx" ON "Preorder"("bookId");

-- CreateIndex
CREATE INDEX "Preorder_tbrItemId_idx" ON "Preorder"("tbrItemId");

-- AddForeignKey
ALTER TABLE "Preorder" ADD CONSTRAINT "Preorder_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "Book"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Preorder" ADD CONSTRAINT "Preorder_tbrItemId_fkey" FOREIGN KEY ("tbrItemId") REFERENCES "GoodreadsTbrItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;


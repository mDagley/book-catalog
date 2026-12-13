-- CreateEnum
CREATE TYPE "DigitalFormat" AS ENUM ('EBOOK', 'AUDIOBOOK');

-- CreateTable
CREATE TABLE "DigitalPurchase" (
    "id" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "format" "DigitalFormat" NOT NULL,
    "store" TEXT,
    "purchasedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DigitalPurchase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SheetImportRow" (
    "rowId" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SheetImportRow_pkey" PRIMARY KEY ("rowId")
);

-- CreateIndex
CREATE INDEX "DigitalPurchase_bookId_idx" ON "DigitalPurchase"("bookId");

-- AddForeignKey
ALTER TABLE "DigitalPurchase" ADD CONSTRAINT "DigitalPurchase_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "Book"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

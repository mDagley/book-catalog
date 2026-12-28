-- AlterTable
ALTER TABLE "Book" ADD COLUMN     "category" TEXT,
ADD COLUMN     "categoryManual" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "CategoryRule" (
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "category" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CategoryRule_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "CategoryState" (
    "id" TEXT NOT NULL,
    "rulesVersion" INTEGER NOT NULL,

    CONSTRAINT "CategoryState_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Book_category_idx" ON "Book"("category");


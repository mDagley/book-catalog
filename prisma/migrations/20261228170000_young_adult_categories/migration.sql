-- AlterTable
ALTER TABLE "Book" ADD COLUMN     "subcategory" TEXT;

-- AlterTable
ALTER TABLE "CategoryState" ADD COLUMN     "youngAdult" BOOLEAN NOT NULL DEFAULT true;


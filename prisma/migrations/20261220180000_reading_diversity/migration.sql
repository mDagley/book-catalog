-- CreateEnum
CREATE TYPE "WorkForm" AS ENUM ('NOVEL', 'GRAPHIC', 'NONFICTION', 'SHORT_FICTION');

-- CreateEnum
CREATE TYPE "AuthorGender" AS ENUM ('WOMAN', 'MAN', 'NONBINARY', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "AuthorPoc" AS ENUM ('YES', 'NOT_DOCUMENTED');

-- AlterTable
ALTER TABLE "ReadingEntry" ADD COLUMN     "diversityFilledAt" TIMESTAMP(3),
ADD COLUMN     "diversityNote" TEXT,
ADD COLUMN     "leadDisability" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "leadLgbtq" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "leadPoc" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "setting" TEXT,
ADD COLUMN     "translatedFrom" TEXT,
ADD COLUMN     "workForm" "WorkForm";

-- CreateTable
CREATE TABLE "AuthorProfile" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameKey" TEXT NOT NULL,
    "country" TEXT,
    "gender" "AuthorGender",
    "poc" "AuthorPoc",
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AuthorProfile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AuthorProfile_nameKey_key" ON "AuthorProfile"("nameKey");

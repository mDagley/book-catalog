-- CreateTable
CREATE TABLE "BookshelfDecor" (
    "id" TEXT NOT NULL DEFAULT 'main',
    "finish" TEXT NOT NULL DEFAULT 'honey',
    "spots" TEXT[],
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BookshelfDecor_pkey" PRIMARY KEY ("id")
);

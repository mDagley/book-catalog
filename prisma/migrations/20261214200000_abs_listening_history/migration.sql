-- Audiobookshelf read statuses and listening sessions.
ALTER TABLE "Book" ADD COLUMN "absReadStatus" "ReadStatus";

ALTER TABLE "EbookCopy" ADD COLUMN "absProgress" DOUBLE PRECISION,
ADD COLUMN "absFinished" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "absStartedAt" TIMESTAMP(3),
ADD COLUMN "absFinishedAt" TIMESTAMP(3),
ADD COLUMN "absProgressUpdatedAt" TIMESTAMP(3);

ALTER TABLE "AudiobookCopy" ADD COLUMN "absProgress" DOUBLE PRECISION,
ADD COLUMN "absFinished" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "absStartedAt" TIMESTAMP(3),
ADD COLUMN "absFinishedAt" TIMESTAMP(3),
ADD COLUMN "absProgressUpdatedAt" TIMESTAMP(3);

CREATE TABLE "ListeningSession" (
    "id" TEXT NOT NULL,
    "absItemId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3) NOT NULL,
    "secondsListened" INTEGER NOT NULL,
    "startPosition" DOUBLE PRECISION NOT NULL,
    "endPosition" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ListeningSession_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ListeningSession_absItemId_startedAt_idx" ON "ListeningSession"("absItemId", "startedAt");

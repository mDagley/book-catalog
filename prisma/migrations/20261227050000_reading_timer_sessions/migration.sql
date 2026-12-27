-- CreateTable
CREATE TABLE "ReadingSession" (
    "id" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "format" "ProgressFormat" NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),
    "seconds" INTEGER,
    "day" TEXT NOT NULL,
    "timeZone" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReadingSession_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ReadingSession_endedAt_idx" ON "ReadingSession"("endedAt");

-- CreateIndex
CREATE INDEX "ReadingSession_day_idx" ON "ReadingSession"("day");

-- CreateIndex
CREATE INDEX "ReadingSession_entryId_startedAt_idx" ON "ReadingSession"("entryId", "startedAt");

-- AddForeignKey
ALTER TABLE "ReadingSession" ADD CONSTRAINT "ReadingSession_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "ReadingEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;


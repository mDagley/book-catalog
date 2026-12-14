-- CreateIndex
CREATE INDEX "AudiobookCopy_coverImagePath_idx" ON "AudiobookCopy"("coverImagePath");

-- CreateIndex
CREATE INDEX "EbookCopy_coverImagePath_idx" ON "EbookCopy"("coverImagePath");

-- CreateIndex
CREATE INDEX "GoodreadsTbrItem_coverImagePath_idx" ON "GoodreadsTbrItem"("coverImagePath");

-- CreateIndex
CREATE INDEX "PhysicalCopy_coverImagePath_idx" ON "PhysicalCopy"("coverImagePath");

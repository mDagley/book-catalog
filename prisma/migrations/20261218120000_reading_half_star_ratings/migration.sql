-- Reading tracker ratings take half stars (0.5 to 5). Existing whole-star
-- ratings convert as they are.
ALTER TABLE "ReadingEntry" ALTER COLUMN "rating" SET DATA TYPE DOUBLE PRECISION;

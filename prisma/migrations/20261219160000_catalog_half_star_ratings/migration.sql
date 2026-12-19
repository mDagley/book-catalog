-- Catalog book ratings take half stars (0.5 to 5), like the reading tracker
-- (issue #97). Existing whole-star ratings convert as they are.
ALTER TABLE "Book" ALTER COLUMN "rating" SET DATA TYPE DOUBLE PRECISION;

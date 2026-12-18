-- TBR books get an optional release date, so "Flag as preorder candidate" is
-- offered only for books that aren't out yet (issue #79). Existing rows are
-- left empty.
ALTER TABLE "GoodreadsTbrItem" ADD COLUMN "releaseDate" DATE;

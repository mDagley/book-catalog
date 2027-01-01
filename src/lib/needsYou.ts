import { prisma } from "@/lib/prisma";
import { NEEDS_RATING_PARAM } from "@/lib/readingTrackerFields";

// The home page's "Needs you" list (issue #178): the review queues that are
// waiting on the owner, each with how many things are in it, so checking
// what needs her is one look instead of a visit to every page. Each count is
// one cheap query on data the app already keeps; a queue with nothing in it
// is left out.
//
// Missing covers has no count here: working it out means listing the cover
// files on disk (see src/lib/coverReport.ts), too slow for every home page
// load, so the home page always links to it instead. Duplicates counts only
// the catalog's saved duplicate groups; the duplicates page also matches TBR
// books against the whole catalog (findTbrDuplicateGroups), too slow here
// too, so when the catalog count is 0 the home page still links the page,
// uncounted.
export interface NeedsYouItem {
  key: string;
  label: string;
  href: string;
  count: number;
}

export async function getNeedsYou(): Promise<NeedsYouItem[]> {
  const [needsRating, duplicateGroups, candidates] = await Promise.all([
    prisma.readingEntry.count({ where: { status: "READ", rating: null } }),
    prisma.duplicateGroup.count(),
    prisma.preorder.count({ where: { status: "CANDIDATE" } }),
  ]);
  const items: NeedsYouItem[] = [
    {
      key: "needs-rating",
      label: "Books to rate",
      href: `/reading?status=${NEEDS_RATING_PARAM}`,
      count: needsRating,
    },
    { key: "duplicates", label: "Duplicate groups", href: "/books/duplicates", count: duplicateGroups },
    { key: "preorder-candidates", label: "Preorder candidates", href: "/preorders/candidates", count: candidates },
  ];
  return items.filter((item) => item.count > 0);
}

import { describe, it, expect, afterEach } from "vitest";
import { prisma } from "@/lib/prisma";
import { collapseIdenticalOtherCopies, getCopyCleanupPlan } from "@/lib/copyCleanup";

const PREFIX = "Test Copy Cleanup";

afterEach(async () => {
  await prisma.physicalCopy.deleteMany({ where: { book: { title: { startsWith: PREFIX } } } });
  await prisma.book.deleteMany({ where: { title: { startsWith: PREFIX } } });
});

async function book(title: string, copies: Array<Record<string, unknown>>) {
  return prisma.book.create({
    data: { title: `${PREFIX} ${title}`, copies: { create: copies as never } },
    select: { id: true },
  });
}

const other = { format: "OTHER" };

describe("copy cleanup (issue #84)", () => {
  it("plans to keep one of three identical Other copies", async () => {
    const b = await book("Exhalation", [other, other, other]);
    const plan = await getCopyCleanupPlan();
    const entry = plan.collapsible.find((x) => x.bookId === b.id);
    expect(entry?.copyCount).toBe(3);
    expect(entry?.removeIds).toHaveLength(2);
    expect(plan.ambiguous.some((x) => x.bookId === b.id)).toBe(false);
  });

  it("only lists books whose Other copies differ or that mix formats", async () => {
    const differ = await book("Differ", [other, { format: "OTHER", publisher: "Tor" }]);
    const mixed = await book("Mixed", [other, other, { format: "PAPERBACK" }]);
    const blankNotes = await book("Blank Notes", [other, { format: "OTHER", specialNotes: "  " }]);
    const single = await book("Single", [other]);
    const paperbacks = await book("Paperbacks", [{ format: "PAPERBACK" }, { format: "PAPERBACK" }]);

    const plan = await getCopyCleanupPlan();
    const collapsibleIds = plan.collapsible.map((x) => x.bookId);
    const ambiguousIds = plan.ambiguous.map((x) => x.bookId);

    expect(ambiguousIds).toEqual(expect.arrayContaining([differ.id, mixed.id]));
    // Blank notes count as no notes.
    expect(collapsibleIds).toContain(blankNotes.id);
    for (const id of [single.id, paperbacks.id]) {
      expect(collapsibleIds).not.toContain(id);
      expect(ambiguousIds).not.toContain(id);
    }
  });

  it("still collapses when only the kept copy has a cover, but not when an extra copy has its own", async () => {
    const order = [{ createdAt: "asc" as const }, { id: "asc" as const }];
    const keeperCover = await book("Keeper Cover", [other, other, other]);
    const keeper = await prisma.physicalCopy.findFirstOrThrow({ where: { bookId: keeperCover.id }, orderBy: order });
    await prisma.physicalCopy.update({ where: { id: keeper.id }, data: { coverImagePath: "test-keeper.jpg" } });

    const extraCover = await book("Extra Cover", [other, other]);
    const [, extra] = await prisma.physicalCopy.findMany({ where: { bookId: extraCover.id }, orderBy: order });
    await prisma.physicalCopy.update({ where: { id: extra.id }, data: { coverImagePath: "test-extra.jpg" } });

    const plan = await getCopyCleanupPlan();
    expect(plan.collapsible.find((x) => x.bookId === keeperCover.id)?.keepId).toBe(keeper.id);
    expect(plan.ambiguous.map((x) => x.bookId)).toContain(extraCover.id);
  });

  it("removes the extra copies, keeps the oldest, and leaves other books alone", async () => {
    const b = await book("Addie", [other, other, other]);
    const oldest = await prisma.physicalCopy.findFirstOrThrow({
      where: { bookId: b.id },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    const differ = await book("Keep Both", [other, { format: "OTHER", specialNotes: "signed" }]);

    const result = await collapseIdenticalOtherCopies();

    expect(result.copiesRemoved).toBeGreaterThanOrEqual(2);
    expect(await prisma.physicalCopy.findMany({ where: { bookId: b.id }, select: { id: true } })).toEqual([
      { id: oldest.id },
    ]);
    expect(await prisma.physicalCopy.count({ where: { bookId: differ.id } })).toBe(2);
    expect((await getCopyCleanupPlan()).collapsible.some((x) => x.bookId === b.id)).toBe(false);
  });
});

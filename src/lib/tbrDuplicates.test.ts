import { describe, it, expect, afterEach } from "vitest";
import { prisma } from "@/lib/prisma";
import { createBookWithCopyData } from "@/lib/books";
import { findTbrDuplicateGroups } from "@/lib/tbrDuplicates";

const PREFIX = "Test TBR Dupes";

afterEach(async () => {
  await prisma.goodreadsTbrItem.deleteMany({ where: { title: { startsWith: PREFIX } } });
  const books = await prisma.book.findMany({
    where: { title: { startsWith: PREFIX } },
    select: { id: true },
  });
  const bookIds = books.map((b) => b.id);
  await prisma.physicalCopy.deleteMany({ where: { bookId: { in: bookIds } } });
  await prisma.book.deleteMany({ where: { id: { in: bookIds } } });
  await prisma.duplicateGroup.deleteMany({ where: { books: { none: {} } } });
});

async function groupsFor(title: string) {
  return (await findTbrDuplicateGroups()).filter((g) => g.entries.some((e) => e.title.startsWith(title)));
}

describe("findTbrDuplicateGroups", () => {
  it("groups a book saved twice on the to-buy list (issue #78)", async () => {
    const a = await prisma.goodreadsTbrItem.create({
      data: { title: `${PREFIX} Yesteryear`, author: "Caro Claire Burke" },
    });
    const b = await prisma.goodreadsTbrItem.create({
      data: { title: `${PREFIX} YESTERYEAR`, author: "Caro Claire Burke", source: "MANUAL" },
    });

    const groups = await findTbrDuplicateGroups();
    const group = groups.find((g) => g.entries.some((e) => e.id === a.id));
    expect(group?.entries.map((e) => [e.kind, e.id, e.detail])).toEqual(
      [
        ["tbr", a.id, "From Goodreads"],
        ["tbr", b.id, "Added here"],
      ].sort((x, y) => x[1].localeCompare(y[1])),
    );
  });

  it("keeps apart same-titled books by different authors, and owned rows", async () => {
    await prisma.goodreadsTbrItem.create({ data: { title: `${PREFIX} Echo`, author: "One Author" } });
    await prisma.goodreadsTbrItem.create({ data: { title: `${PREFIX} Echo`, author: "Another Author" } });
    await prisma.goodreadsTbrItem.create({ data: { title: `${PREFIX} Owned`, author: "A", owned: true } });
    await prisma.goodreadsTbrItem.create({ data: { title: `${PREFIX} Owned`, author: "A" } });

    expect(await groupsFor(`${PREFIX} Echo`)).toEqual([]);
    expect(await groupsFor(`${PREFIX} Owned`)).toEqual([]);
  });

  it("keeps different volumes and an adaptation apart", async () => {
    await prisma.goodreadsTbrItem.create({ data: { title: `${PREFIX} Saga, Vol. 1`, author: "A" } });
    await prisma.goodreadsTbrItem.create({ data: { title: `${PREFIX} Saga, Vol. 2`, author: "A" } });
    await prisma.goodreadsTbrItem.create({ data: { title: `${PREFIX} Saga`, author: "A" } });
    await prisma.goodreadsTbrItem.create({
      data: { title: `${PREFIX} Saga: The Graphic Novel`, author: "A" },
    });

    expect(await groupsFor(`${PREFIX} Saga`)).toEqual([]);
  });

  it("groups a to-buy book with a catalog book that has its ISBN", async () => {
    const created = await createBookWithCopyData({
      title: `${PREFIX} Catalog Title`,
      author: "",
      isbn: "9780000000171",
      format: "PAPERBACK",
      publisher: "",
      publishYear: "",
      specialNotes: "",
    });
    if ("error" in created) throw new Error(created.error);
    const tbr = await prisma.goodreadsTbrItem.create({
      data: { title: `${PREFIX} Differently Worded`, isbn: "978-0-00-000017-1" },
    });

    const [group] = await groupsFor(`${PREFIX} Differently Worded`);
    expect(group.entries.map((e) => [e.kind, e.id])).toEqual([
      ["book", created.bookId],
      ["tbr", tbr.id],
    ]);
    expect(group.entries[0].detail).toBe("1 copy");
  });

  it("leaves catalog-only duplicates to the catalog check", async () => {
    for (const title of [`${PREFIX} Twice In Catalog`, `${PREFIX} Twice In Catalog`]) {
      const created = await createBookWithCopyData({
        title,
        author: "",
        isbn: "",
        format: "PAPERBACK",
        publisher: "",
        publishYear: "",
        specialNotes: "",
      });
      if ("error" in created) throw new Error(created.error);
    }
    expect(await groupsFor(`${PREFIX} Twice In Catalog`)).toEqual([]);
  });
});

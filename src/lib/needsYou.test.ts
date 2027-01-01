import { describe, it, expect, afterEach } from "vitest";
import { prisma } from "@/lib/prisma";
import { getNeedsYou } from "@/lib/needsYou";

const PREFIX = "Needs You Fixture";

afterEach(async () => {
  await prisma.readingEntry.deleteMany({ where: { title: { startsWith: PREFIX } } });
});

describe("getNeedsYou (issue #178)", () => {
  it("counts Read books with no rating, and drops empty queues", async () => {
    const before = (await getNeedsYou()).find((item) => item.key === "needs-rating")?.count ?? 0;
    await prisma.readingEntry.createMany({
      data: [
        { title: `${PREFIX} Unrated`, status: "READ" },
        { title: `${PREFIX} Rated`, status: "READ", rating: 4 },
        { title: `${PREFIX} Reading`, status: "READING" },
      ],
    });
    const items = await getNeedsYou();
    const rating = items.find((item) => item.key === "needs-rating");
    expect(rating?.count).toBe(before + 1);
    expect(rating?.href).toBe("/reading?status=needs_rating");
    expect(items.every((item) => item.count > 0)).toBe(true);
  });
});

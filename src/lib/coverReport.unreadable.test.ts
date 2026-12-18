import { describe, it, expect, vi, afterEach } from "vitest";

vi.mock("@/lib/coverStorage", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/coverStorage")>();
  return {
    ...actual,
    listStoredCoverFiles: vi.fn(async () => ({ status: "unreadable" as const, error: "EACCES" })),
  };
});

import { prisma } from "@/lib/prisma";
import { getCoverReport } from "@/lib/coverReport";

afterEach(async () => {
  await prisma.physicalCopy.deleteMany({ where: { book: { title: { startsWith: "Test Covers Unreadable" } } } });
  await prisma.book.deleteMany({ where: { title: { startsWith: "Test Covers Unreadable" } } });
  await prisma.goodreadsTbrItem.deleteMany({ where: { title: { startsWith: "Test Covers Unreadable" } } });
});

describe("getCoverReport when the uploads folder can't be read", () => {
  it("doesn't count saved covers as gone", async () => {
    const name = "aaaaaaaa-0000-4000-8000-000000000003.jpg";
    await prisma.book.create({
      data: { title: "Test Covers Unreadable Book", copies: { create: { format: "PAPERBACK", coverImagePath: name } } },
    });
    await prisma.goodreadsTbrItem.create({ data: { title: "Test Covers Unreadable TBR", coverImagePath: name } });

    const report = await getCoverReport();

    expect(report.uploadsFolder).toBe("unreadable");
    expect(report.storedFiles).toBe(0);
    expect(report.catalog).toMatchObject({ total: 1, withCover: 1, fileMissing: 0, missing: 0 });
    expect(report.toBuy).toMatchObject({ total: 1, withCover: 1, fileMissing: 0, missing: 0 });
  });
});

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { prisma } from "@/lib/prisma";
import { parseDecorBulkEditText, runDecorBulkEdit } from "@/lib/decorBulkEdit";
import { buildExportCsv } from "@/lib/exportData";

const PREFIX = "Test Decor Bulk";

async function cleanUp() {
  await prisma.decorAsset.deleteMany({ where: { label: { startsWith: PREFIX } } });
}

beforeEach(cleanUp);
afterEach(cleanUp);

function parse(text: string) {
  const parsed = parseDecorBulkEditText(text);
  if ("error" in parsed) throw new Error(parsed.error);
  return parsed;
}

let n = 0;
async function makePiece(suffix: string, data: { tags?: string[]; size?: string; onShelf?: boolean } = {}) {
  n++;
  return prisma.decorAsset.create({
    data: { label: `${PREFIX} ${suffix}`, filename: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}.png`, ...data },
  });
}

async function downloadFixtures(): Promise<string> {
  const lines = (await buildExportCsv("decor")).split("\r\n");
  return [lines[0], ...lines.slice(1).filter((line) => line.includes(PREFIX))].join("\r\n");
}

describe("parseDecorBulkEditText", () => {
  it("refuses a book list", () => {
    expect(parseDecorBulkEditText("id,title,rating\nx,y,4")).toEqual({ error: expect.stringMatching(/book list/) });
    expect(parseDecorBulkEditText("id,picture\nx,y.png")).toHaveProperty("error");
  });
});

describe("runDecorBulkEdit", () => {
  it("changes nothing when the download comes back as it is", async () => {
    await makePiece("Ship", { tags: ["sci-fi", "series: Skyward", "author: Sanderson, Brandon", "category: Sci-fi"], size: "small" });
    await makePiece("Plain", { onShelf: false });
    const report = await runDecorBulkEdit(parse(await downloadFixtures()), { commit: false });
    expect(report.changed).toEqual([]);
    expect(report.errors).toEqual([]);
    expect(report.refused).toEqual([]);
    expect(report.unchanged).toBe(2);
  });

  it("previews, then saves name, size, shelf, tags and Goes with", async () => {
    const piece = await makePiece("Lamp", { tags: ["cozy"] });
    const text = [
      "id,name,tags,size,on_shelf,goes_with_categories,goes_with_authors,goes_with_series,goes_with_books",
      `${piece.id},${PREFIX} Lantern,"Cozy, bookend",large,no,"fantasy, Horror","Sanderson, Brandon; Jemisin, N. K.",Skyward,`,
    ].join("\n");
    const preview = await runDecorBulkEdit(parse(text), { commit: false });
    expect(preview.changed[0].changes.map((c) => c.label)).toEqual([
      "Name",
      "Tags",
      "Size",
      "On the shelf",
      "Goes with categories",
      "Goes with authors",
      "Goes with series",
    ]);
    expect((await prisma.decorAsset.findUniqueOrThrow({ where: { id: piece.id } })).size).toBe("medium");

    await runDecorBulkEdit(parse(text), { commit: true });
    const after = await prisma.decorAsset.findUniqueOrThrow({ where: { id: piece.id } });
    expect(after).toMatchObject({ label: `${PREFIX} Lantern`, size: "large", onShelf: false });
    expect(after.tags).toEqual([
      "cozy",
      "bookend",
      "category: Fantasy",
      "category: Horror",
      "author: Sanderson, Brandon",
      "author: Jemisin, N. K.",
      "series: Skyward",
    ]);
    const again = await runDecorBulkEdit(parse(text), { commit: true });
    expect(again.changed).toEqual([]);
  });

  it("clears Goes with, refuses a new picture and checks values", async () => {
    const piece = await makePiece("Dragon", { tags: ["series: Wings of Fire"] });
    const text = [
      "id,picture,name,size,on_shelf,goes_with_series,goes_with_categories",
      `${piece.id},other.png,(clear),huge,maybe,(clear),Westerns`,
    ].join("\n");
    const report = await runDecorBulkEdit(parse(text), { commit: true });
    expect(report.refused.map((r) => r.column)).toEqual(["picture"]);
    expect(report.errors.map((e) => e.column)).toEqual(["name", "size", "on_shelf", "goes_with_categories"]);
    expect((await prisma.decorAsset.findUniqueOrThrow({ where: { id: piece.id } })).tags).toEqual([]);
  });

  it("reports an id that matches no picture", async () => {
    const report = await runDecorBulkEdit(parse("id,size\nnope,small\n"), { commit: false });
    expect(report.notFound).toEqual([{ line: 2, id: "nope" }]);
  });
});

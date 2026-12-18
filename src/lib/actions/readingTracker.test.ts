import { describe, it, expect, afterEach, vi } from "vitest";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { importReadingEntries } from "@/lib/actions/readingTracker";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

const PREFIX = "Reading Import Action Fixture";

afterEach(async () => {
  await prisma.readingEntry.deleteMany({ where: { title: { startsWith: PREFIX } } });
  vi.mocked(revalidatePath).mockClear();
});

function form(mode: string, text: string): FormData {
  const data = new FormData();
  data.set("mode", mode);
  data.set("text", text);
  return data;
}

describe("importReadingEntries", () => {
  const text = `title,author,status,rating\n${PREFIX} One,Abby Jimenez,Finished,4.5\n${PREFIX} Two,,Want to Read,`;

  it("previews without saving, then imports", async () => {
    const preview = await importReadingEntries({}, form("preview", text));
    expect(preview.mode).toBe("preview");
    expect(preview.report?.added).toHaveLength(2);
    expect(await prisma.readingEntry.count({ where: { title: { startsWith: PREFIX } } })).toBe(0);
    expect(revalidatePath).not.toHaveBeenCalled();

    const imported = await importReadingEntries({}, form("import", text));
    expect(imported.mode).toBe("import");
    expect(imported.report?.added).toHaveLength(2);
    expect(await prisma.readingEntry.count({ where: { title: { startsWith: PREFIX } } })).toBe(2);
    expect(revalidatePath).toHaveBeenCalledWith("/reading");
  });

  it("treats any other button value as a preview", async () => {
    const result = await importReadingEntries({}, form("anything", text));
    expect(result.mode).toBe("preview");
    expect(await prisma.readingEntry.count({ where: { title: { startsWith: PREFIX } } })).toBe(0);
  });

  it("returns the parse error for unusable text", async () => {
    expect(await importReadingEntries({}, form("import", ""))).toEqual({
      error: "Paste some rows or choose a file first",
    });
  });
});

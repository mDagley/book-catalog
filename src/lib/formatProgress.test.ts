import { describe, it, expect, afterEach } from "vitest";
import { prisma } from "@/lib/prisma";
import { clearFormatProgress, listFormatProgress, saveFormatProgress } from "@/lib/formatProgress";
import { listReadingEntries } from "@/lib/readingTracker";

// Titles unique to this file, so nothing here collides with other test files'
// fixtures.
const PREFIX = "Format Progress Fixture";

afterEach(async () => {
  // Progress goes with its entry (onDelete: Cascade).
  await prisma.readingEntry.deleteMany({ where: { title: { startsWith: PREFIX } } });
});

async function entry(status: "READING" | "READ" = "READING") {
  return prisma.readingEntry.create({ data: { title: `${PREFIX} ${status}`, status } });
}

describe("saveFormatProgress", () => {
  it("keeps one record per format and replaces it on the next save", async () => {
    const e = await entry();
    expect(
      await saveFormatProgress(e.id, { format: "PRINT", unit: "PAGES", position: "50", total: "300" }),
    ).toEqual({ ok: true });
    expect(
      await saveFormatProgress(e.id, { format: "PRINT", unit: "PERCENT", position: "40", total: "" }),
    ).toEqual({ ok: true });
    const rows = await listFormatProgress(e.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ format: "PRINT", unit: "PERCENT", position: 40, total: null });
  });

  it("keeps each format's progress side by side, newest first", async () => {
    const e = await entry();
    await saveFormatProgress(e.id, { format: "PRINT", unit: "PAGES", position: "50", total: "300" });
    // So the two saves never share a timestamp.
    await new Promise((resolve) => setTimeout(resolve, 10));
    await saveFormatProgress(e.id, {
      format: "AUDIOBOOK",
      unit: "MINUTES",
      position: "2:15",
      total: "10:00",
    });
    const rows = await listFormatProgress(e.id);
    expect(rows.map((r) => r.format)).toEqual(["AUDIOBOOK", "PRINT"]);
    expect(rows[0]).toMatchObject({ unit: "MINUTES", position: 135, total: 600 });

    // The list page's card gets only the format updated last.
    const listed = (await listReadingEntries("READING")).find((x) => x.id === e.id);
    expect(listed?.progress?.map((p) => p.format)).toEqual(["AUDIOBOOK"]);
  });

  it("never changes the entry's status", async () => {
    const e = await entry("READ");
    await saveFormatProgress(e.id, { format: "EBOOK", unit: "PERCENT", position: "20", total: "" });
    const after = await prisma.readingEntry.findUniqueOrThrow({ where: { id: e.id } });
    expect(after.status).toBe("READ");
  });

  it("refuses bad input and a deleted entry, saving nothing", async () => {
    const e = await entry();
    expect(
      await saveFormatProgress(e.id, { format: "AUDIOBOOK", unit: "PAGES", position: "10", total: "" }),
    ).toHaveProperty("error");
    expect(await listFormatProgress(e.id)).toEqual([]);
    expect(
      await saveFormatProgress("missing-entry", {
        format: "PRINT",
        unit: "PAGES",
        position: "10",
        total: "",
      }),
    ).toEqual({ error: "That book is no longer in your reading tracker" });
  });
});

describe("clearFormatProgress", () => {
  it("removes one format and keeps the others", async () => {
    const e = await entry();
    await saveFormatProgress(e.id, { format: "PRINT", unit: "PAGES", position: "50", total: "" });
    await saveFormatProgress(e.id, { format: "EBOOK", unit: "PERCENT", position: "10", total: "" });
    expect(await clearFormatProgress(e.id, "PRINT")).toBe(true);
    expect(await clearFormatProgress(e.id, "PRINT")).toBe(false);
    expect(await clearFormatProgress(e.id, "NOT_A_FORMAT")).toBe(false);
    expect((await listFormatProgress(e.id)).map((r) => r.format)).toEqual(["EBOOK"]);
  });

  it("goes with the entry when the entry is deleted", async () => {
    const e = await entry();
    await saveFormatProgress(e.id, { format: "PRINT", unit: "PAGES", position: "50", total: "" });
    await prisma.readingEntry.delete({ where: { id: e.id } });
    expect(await prisma.readingProgress.count({ where: { entryId: e.id } })).toBe(0);
  });
});

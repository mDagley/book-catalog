import { describe, it, expect, afterEach, beforeEach } from "vitest";
import { prisma } from "@/lib/prisma";
import {
  addQuote,
  deleteQuote,
  listEntryQuotes,
  listQuotes,
  parseQuoteInput,
  QUOTE_ENTRY_GONE_ERROR,
  QUOTE_GONE_ERROR,
  tidyQuoteText,
  updateQuote,
} from "@/lib/quotes";

const PREFIX = "Quotes Fixture";

async function cleanUp() {
  await prisma.readingEntry.deleteMany({ where: { title: { startsWith: PREFIX } } });
}
beforeEach(cleanUp);
afterEach(cleanUp);

describe("tidyQuoteText", () => {
  it("keeps paragraphs and drops stray spaces and gaps", () => {
    expect(tidyQuoteText("  One  \r\nline.\r\n\r\n\r\n\r\nTwo.  ")).toBe("One\nline.\n\nTwo.");
  });
});

describe("parseQuoteInput", () => {
  it("needs some text and keeps blanks as empty", () => {
    expect(parseQuoteInput({ text: "  ", location: "", note: "" })).toEqual({ error: expect.any(String) });
    expect(parseQuoteInput({ text: "Hi", location: "  p.  4 ", note: "  " })).toEqual({
      text: "Hi",
      location: "p. 4",
      note: null,
    });
  });

  it("turns away text over the limits", () => {
    expect(parseQuoteInput({ text: "a".repeat(5001), location: "", note: "" })).toHaveProperty("error");
    expect(parseQuoteInput({ text: "a", location: "x".repeat(101), note: "" })).toHaveProperty("error");
    expect(parseQuoteInput({ text: "a", location: "", note: "n".repeat(1001) })).toHaveProperty("error");
  });
});

describe("saved quotes", () => {
  it("adds, edits, lists, searches and deletes a quote", async () => {
    const entry = await prisma.readingEntry.create({ data: { title: `${PREFIX} Circe`, author: "Quotefixture Writer" } });
    const added = await addQuote(entry.id, { text: "But in a solitary life...", location: "p. 300", note: "" });
    if ("error" in added) throw new Error(added.error);
    expect(added).toMatchObject({ entryId: entry.id, location: "p. 300", note: null });

    const updated = await updateQuote(added.id, { text: "Edited words.", location: "", note: "Loved it" });
    expect(updated).toMatchObject({ text: "Edited words.", location: null, note: "Loved it" });
    expect((await listEntryQuotes(entry.id)).map((q) => q.id)).toEqual([added.id]);

    expect((await listQuotes({ search: "edited" })).total).toBe(1);
    expect((await listQuotes({ search: "quotefixture writer" })).quotes.map((q) => q.id)).toEqual([added.id]);
    expect((await listQuotes({ search: `${PREFIX} circe` })).quotes[0].entry.title).toBe(`${PREFIX} Circe`);
    expect((await listQuotes({ search: "no such words zzz" })).total).toBe(0);

    expect(await deleteQuote(added.id)).toEqual({ entryId: entry.id });
    expect(await deleteQuote(added.id)).toBeNull();
    expect(await updateQuote(added.id, { text: "x", location: "", note: "" })).toEqual({ error: QUOTE_GONE_ERROR });
  });

  it("won't add a quote to a book that's gone, and goes with its book", async () => {
    expect(await addQuote("missing-entry", { text: "x", location: "", note: "" })).toEqual({
      error: QUOTE_ENTRY_GONE_ERROR,
    });
    const entry = await prisma.readingEntry.create({ data: { title: `${PREFIX} Gone` } });
    const added = await addQuote(entry.id, { text: "Kept?", location: "", note: "" });
    if ("error" in added) throw new Error(added.error);
    await prisma.readingEntry.delete({ where: { id: entry.id } });
    expect(await prisma.quote.findUnique({ where: { id: added.id } })).toBeNull();
  });
});

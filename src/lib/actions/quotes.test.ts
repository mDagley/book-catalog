import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { addQuoteAction, deleteQuoteAction, updateQuoteAction } from "@/lib/actions/quotes";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

const PREFIX = "Quote Action Fixture";

async function cleanUp() {
  await prisma.readingEntry.deleteMany({ where: { title: { startsWith: PREFIX } } });
  vi.mocked(redirect).mockClear();
}
beforeEach(cleanUp);
afterEach(cleanUp);

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [k, v] of Object.entries(fields)) data.set(k, v);
  return data;
}

describe("quote actions", () => {
  it("saves a quote and goes back to the book's quotes", async () => {
    const entry = await prisma.readingEntry.create({ data: { title: `${PREFIX} A` } });
    await addQuoteAction(entry.id, {}, form({ text: "A line.", location: "p. 9", note: "" }));
    expect(redirect).toHaveBeenCalledWith(`/reading/${entry.id}?saved=quote-added#quotes`);
    expect(await prisma.quote.count({ where: { entryId: entry.id } })).toBe(1);
  });

  it("keeps what was typed when a save is turned away", async () => {
    const entry = await prisma.readingEntry.create({ data: { title: `${PREFIX} B` } });
    const state = await addQuoteAction(entry.id, {}, form({ text: " ", location: "p. 9", note: "mine" }));
    expect(state.error).toBeTruthy();
    expect(state.values).toEqual({ text: " ", location: "p. 9", note: "mine" });
    expect(redirect).not.toHaveBeenCalled();
  });

  it("edits and deletes a quote", async () => {
    const entry = await prisma.readingEntry.create({ data: { title: `${PREFIX} C` } });
    const quote = await prisma.quote.create({ data: { entryId: entry.id, text: "Old." } });
    await updateQuoteAction(quote.id, {}, form({ text: "New.", location: "", note: "" }));
    expect(redirect).toHaveBeenCalledWith(`/reading/quotes/${quote.id}?saved=quote-saved`);
    expect((await prisma.quote.findUniqueOrThrow({ where: { id: quote.id } })).text).toBe("New.");

    await deleteQuoteAction(quote.id);
    expect(redirect).toHaveBeenLastCalledWith(`/reading/${entry.id}?saved=quote-deleted#quotes`);
    expect(await prisma.quote.count({ where: { id: quote.id } })).toBe(0);
  });

  it("says so when the quote to delete is already gone", async () => {
    vi.mocked(redirect).mockImplementationOnce(() => {
      throw new Error("NEXT_REDIRECT");
    });
    await expect(deleteQuoteAction("missing")).rejects.toThrow("NEXT_REDIRECT");
    expect(redirect).toHaveBeenCalledWith("/reading/quotes?saved=quote-not-found");
  });
});

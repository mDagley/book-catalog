// Favorite quotes on reading tracker entries (issue #109). A quote is saved
// only from the form on the entry's page or the quote's own page, so its text
// is always what the owner kept, never a photo reading she didn't check.

import type { Quote } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { QUOTE_LOCATION_MAX_LENGTH, QUOTE_MAX_LENGTH, QUOTE_NOTE_MAX_LENGTH, tidyQuoteText } from "@/lib/quoteLimits";

export { QUOTE_LOCATION_MAX_LENGTH, QUOTE_MAX_LENGTH, QUOTE_NOTE_MAX_LENGTH, tidyQuoteText };

export interface QuoteInput {
  text: string;
  location: string;
  note: string;
}

export interface QuoteData {
  text: string;
  location: string | null;
  note: string | null;
}

export function parseQuoteInput(input: QuoteInput): QuoteData | { error: string } {
  const text = tidyQuoteText(input.text);
  const location = input.location.replace(/\s+/g, " ").trim();
  const note = input.note.trim();
  if (!text) return { error: "Type or read in the quote first." };
  if (text.length > QUOTE_MAX_LENGTH) {
    return { error: `A quote can be at most ${QUOTE_MAX_LENGTH.toLocaleString("en-US")} characters.` };
  }
  if (location.length > QUOTE_LOCATION_MAX_LENGTH) {
    return { error: `Where it is in the book can be at most ${QUOTE_LOCATION_MAX_LENGTH} characters.` };
  }
  if (note.length > QUOTE_NOTE_MAX_LENGTH) {
    return { error: `The note can be at most ${QUOTE_NOTE_MAX_LENGTH.toLocaleString("en-US")} characters.` };
  }
  return { text, location: location || null, note: note || null };
}

export const QUOTE_ENTRY_GONE_ERROR = "That book is no longer in your reading tracker.";
export const QUOTE_GONE_ERROR = "That quote is no longer saved.";

export async function addQuote(entryId: string, input: QuoteInput): Promise<Quote | { error: string }> {
  const parsed = parseQuoteInput(input);
  if ("error" in parsed) return parsed;
  const entry = await prisma.readingEntry.findUnique({ where: { id: entryId }, select: { id: true } });
  if (!entry) return { error: QUOTE_ENTRY_GONE_ERROR };
  return prisma.quote.create({ data: { entryId, ...parsed } });
}

export async function updateQuote(quoteId: string, input: QuoteInput): Promise<Quote | { error: string }> {
  const parsed = parseQuoteInput(input);
  if ("error" in parsed) return parsed;
  const { count } = await prisma.quote.updateMany({ where: { id: quoteId }, data: parsed });
  if (count === 0) return { error: QUOTE_GONE_ERROR };
  return prisma.quote.findUniqueOrThrow({ where: { id: quoteId } });
}

// Returns the entry the quote was on, or null when it was already gone.
export async function deleteQuote(quoteId: string): Promise<{ entryId: string } | null> {
  const quote = await prisma.quote.findUnique({ where: { id: quoteId }, select: { entryId: true } });
  if (!quote) return null;
  const { count } = await prisma.quote.deleteMany({ where: { id: quoteId } });
  return count > 0 ? { entryId: quote.entryId } : null;
}

export function listEntryQuotes(entryId: string): Promise<Quote[]> {
  return prisma.quote.findMany({ where: { entryId }, orderBy: { createdAt: "desc" } });
}

export type QuoteWithEntry = Quote & { entry: { id: string; title: string; author: string | null } };

export const QUOTES_PAGE_SIZE = 50;

// Every saved quote, newest first, for /reading/quotes. The search matches
// the quote, its note, or the book's title or author, ignoring case.
export async function listQuotes({
  search = "",
  page = 1,
}: { search?: string; page?: number } = {}): Promise<{ quotes: QuoteWithEntry[]; total: number }> {
  const q = search.trim();
  const where = q
    ? {
        OR: [
          { text: { contains: q, mode: "insensitive" as const } },
          { note: { contains: q, mode: "insensitive" as const } },
          { entry: { title: { contains: q, mode: "insensitive" as const } } },
          { entry: { author: { contains: q, mode: "insensitive" as const } } },
        ],
      }
    : {};
  const safePage = Number.isInteger(page) && page > 0 ? page : 1;
  const [quotes, total] = await Promise.all([
    prisma.quote.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      include: { entry: { select: { id: true, title: true, author: true } } },
      skip: (safePage - 1) * QUOTES_PAGE_SIZE,
      take: QUOTES_PAGE_SIZE,
    }),
    prisma.quote.count({ where }),
  ]);
  return { quotes, total };
}

export function getQuote(quoteId: string): Promise<QuoteWithEntry | null> {
  return prisma.quote.findUnique({
    where: { id: quoteId },
    include: { entry: { select: { id: true, title: true, author: true } } },
  });
}

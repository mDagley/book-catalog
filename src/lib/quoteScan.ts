// Quote from a page photo (issue #109): reads the text of a photographed
// book page (or a screenshot of an ebook page) with Claude's vision model, so
// the quote form can be filled without typing. Reading saves nothing: the
// text goes into the form, where the owner trims it to the quote and fixes
// any misread word before pressing Save.
//
// Uses the same API key, SDK and request shape as the shelf scan (issue
// #108): ANTHROPIC_API_KEY on the server, claude-opus-5-6 by default
// (QUOTE_SCAN_MODEL overrides it), a JSON schema for the reply and the
// server-side fallback when the main model declines a photo.

import Anthropic from "@anthropic-ai/sdk";
import type { PhotoType } from "@/lib/photoUpload";
import type { PageReading } from "@/lib/quoteReading";
import { QUOTE_LOCATION_MAX_LENGTH, QUOTE_MAX_LENGTH, tidyQuoteText } from "@/lib/quotes";

export type { PageReading } from "@/lib/quoteReading";

export const DEFAULT_QUOTE_SCAN_MODEL = "claude-opus-5-6";

export const PAGE_READING_PROMPT = `This is a photo of a page from a book the owner is reading, or a screenshot of an ebook page. She wants to save a favorite quote from it.
Copy the text on the page exactly as printed, in reading order. Keep each paragraph as its own paragraph, separated by a blank line, and join lines within a paragraph into one line. Rejoin words split by a hyphen at a line break. Keep the original spelling and punctuation; don't correct, modernize or summarize anything.
Leave out running headers and footers (the book or chapter title repeated at the top or bottom), but put the printed page number, if one shows, in pageNumber as just the number. Otherwise leave pageNumber empty.
If part of the text is visibly marked by the reader (highlighted, underlined, bracketed, circled, or pointed at with a finger or a pen), put exactly that part in marked as well. Otherwise leave marked empty.
Set legibility to "partly" if any words are cut off at the edge, blurry, in shadow or covered, and "clear" otherwise. Never guess or fill in a word you can't see.
If the photo shows no readable page text, return empty strings.`;

export const PAGE_READING_SCHEMA = {
  type: "object",
  properties: {
    pageText: { type: "string" },
    marked: { type: "string" },
    pageNumber: { type: "string" },
    legibility: { type: "string", enum: ["clear", "partly"] },
  },
  required: ["pageText", "marked", "pageNumber", "legibility"],
  additionalProperties: false,
};

export class QuoteScanError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "QuoteScanError";
  }
}

export function isQuoteScanError(error: unknown): error is QuoteScanError {
  return error instanceof Error && error.name === "QuoteScanError";
}

function clip(value: unknown, max: number): string {
  return typeof value === "string" ? tidyQuoteText(value).slice(0, max) : "";
}

// Validates the model's JSON reply. Anything malformed reads as an empty
// page rather than being trusted.
export function parsePageReading(text: string): PageReading {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    data = null;
  }
  const reply = (data ?? {}) as Record<string, unknown>;
  // The page number is a short label, never a paragraph.
  const pageNumber = clip(reply.pageNumber, QUOTE_LOCATION_MAX_LENGTH).replace(/\s+/g, " ");
  return {
    pageText: clip(reply.pageText, QUOTE_MAX_LENGTH * 2),
    marked: clip(reply.marked, QUOTE_MAX_LENGTH),
    pageNumber: /^\d{1,5}$|^[ivxlcdm]{1,8}$/i.test(pageNumber) ? pageNumber : "",
    legibility: reply.legibility === "partly" ? "partly" : "clear",
  };
}

// The subset of the SDK client this module uses, so tests can pass a fake.
export interface VisionClient {
  beta: { messages: { create: Anthropic["beta"]["messages"]["create"] } };
}

export async function readPagePhoto(
  imageBase64: string,
  mediaType: PhotoType,
  client: VisionClient = new Anthropic(),
): Promise<PageReading> {
  let response: Anthropic.Beta.BetaMessage;
  try {
    response = (await client.beta.messages.create({
      model: process.env.QUOTE_SCAN_MODEL?.trim() || DEFAULT_QUOTE_SCAN_MODEL,
      max_tokens: 16000,
      // If the main model declines a photo, the API retries it on a fallback
      // model inside the same call instead of failing the reading.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: {
        effort: "medium",
        format: { type: "json_schema", schema: PAGE_READING_SCHEMA },
      },
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: mediaType, data: imageBase64 } },
            { type: "text", text: PAGE_READING_PROMPT },
          ],
        },
      ],
    })) as Anthropic.Beta.BetaMessage;
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) {
      throw new QuoteScanError("The photo reader's API key was turned down. Check ANTHROPIC_API_KEY on the server.");
    }
    if (error instanceof Anthropic.RateLimitError) {
      throw new QuoteScanError("The photo reader is busy right now. Try again in a minute, or type the quote.");
    }
    if (error instanceof Anthropic.APIError) {
      throw new QuoteScanError("The photo reader couldn't be reached. Try again, or type the quote.");
    }
    throw error;
  }

  // A refusal, a reply that never matched the schema, or a cut-off reply
  // all mean nothing usable came back.
  if (response.stop_reason !== "end_turn") {
    throw new QuoteScanError("The page couldn't be read. Try a closer, sharper photo, or type the quote.");
  }
  const text = response.content
    .filter((block): block is Anthropic.Beta.BetaTextBlock => block.type === "text")
    .map((block) => block.text)
    .join("");
  return parsePageReading(text);
}

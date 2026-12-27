import { describe, it, expect, vi } from "vitest";
import Anthropic from "@anthropic-ai/sdk";
import { parsePageReading, readPagePhoto, QuoteScanError, type VisionClient } from "@/lib/quoteScan";
import { startingQuoteText } from "@/lib/quoteReading";
import { sniffImageType } from "@/lib/photoUpload";

describe("parsePageReading", () => {
  it("keeps paragraphs, the marked part and a printed page number", () => {
    const reading = parsePageReading(
      JSON.stringify({
        pageText: "First paragraph.  \r\n\r\n\r\nSecond one.",
        marked: "Second one.",
        pageNumber: " 112 ",
        legibility: "partly",
      }),
    );
    expect(reading).toEqual({
      pageText: "First paragraph.\n\nSecond one.",
      marked: "Second one.",
      pageNumber: "112",
      legibility: "partly",
    });
  });

  it("takes roman page numbers and drops anything that isn't a page number", () => {
    expect(parsePageReading('{"pageText":"x","marked":"","pageNumber":"xiv","legibility":"clear"}').pageNumber).toBe("xiv");
    expect(parsePageReading('{"pageText":"x","marked":"","pageNumber":"Chapter Two","legibility":"clear"}').pageNumber).toBe("");
  });

  it("reads a malformed reply as an empty page", () => {
    expect(parsePageReading("not json")).toEqual({ pageText: "", marked: "", pageNumber: "", legibility: "clear" });
    expect(parsePageReading('{"pageText": 5}')).toEqual({ pageText: "", marked: "", pageNumber: "", legibility: "clear" });
  });
});

describe("startingQuoteText", () => {
  it("starts from the marked lines, or else the whole page", () => {
    expect(startingQuoteText({ pageText: "All of it.", marked: "It.", pageNumber: "", legibility: "clear" })).toBe("It.");
    expect(startingQuoteText({ pageText: "All of it.", marked: "", pageNumber: "", legibility: "clear" })).toBe("All of it.");
    expect(startingQuoteText({ pageText: "a".repeat(9000), marked: "", pageNumber: "", legibility: "clear" })).toHaveLength(5000);
  });
});

describe("sniffImageType", () => {
  it("reads the real type from the first bytes", () => {
    expect(sniffImageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffImageType(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe("image/png");
    expect(sniffImageType(new Uint8Array([0x47, 0x49, 0x46, 0x38]))).toBe("image/gif");
    expect(
      sniffImageType(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])),
    ).toBe("image/webp");
    expect(sniffImageType(new TextEncoder().encode("%PDF-1.7"))).toBeNull();
  });
});

describe("readPagePhoto", () => {
  function fakeClient(result: unknown): { client: VisionClient; create: ReturnType<typeof vi.fn> } {
    const create = vi.fn(async () => {
      if (result instanceof Error) throw result;
      return result;
    });
    return { client: { beta: { messages: { create } } } as unknown as VisionClient, create };
  }

  const reply = { pageText: "Words on a page.", marked: "", pageNumber: "7", legibility: "clear" };

  it("sends the photo with a JSON schema and returns the page", async () => {
    const { client, create } = fakeClient({
      stop_reason: "end_turn",
      content: [
        { type: "thinking", thinking: "" },
        { type: "text", text: JSON.stringify(reply) },
      ],
    });
    expect(await readPagePhoto("AAAA", "image/jpeg", client)).toEqual(reply);
    const params = create.mock.calls[0][0];
    expect(params.model).toBe("claude-opus-5-6");
    expect(params.fallbacks).toBe("default");
    expect(params.betas).toEqual(["server-side-fallback-2026-07-01"]);
    expect(params.output_config.format.type).toBe("json_schema");
    expect(params.messages[0].content[0]).toEqual({
      type: "image",
      source: { type: "base64", media_type: "image/jpeg", data: "AAAA" },
    });
  });

  it("uses QUOTE_SCAN_MODEL when set", async () => {
    process.env.QUOTE_SCAN_MODEL = "claude-haiku-5-5";
    try {
      const { client, create } = fakeClient({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(reply) }] });
      await readPagePhoto("AAAA", "image/png", client);
      expect(create.mock.calls[0][0].model).toBe("claude-haiku-5-5");
    } finally {
      delete process.env.QUOTE_SCAN_MODEL;
    }
  });

  it("turns a refusal, schema failure or cut-off reply into a plain error", async () => {
    for (const stop_reason of ["refusal", "max_tokens", "schema_enforcement_failed"]) {
      const { client } = fakeClient({ stop_reason, content: [] });
      await expect(readPagePhoto("AAAA", "image/jpeg", client)).rejects.toBeInstanceOf(QuoteScanError);
    }
  });

  it("turns an API failure into a plain error", async () => {
    const { client } = fakeClient(new Anthropic.APIConnectionError({ message: "down" }));
    await expect(readPagePhoto("AAAA", "image/jpeg", client)).rejects.toThrow(/couldn't be reached/);
  });
});

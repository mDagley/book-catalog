import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@/lib/shelfScan", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/shelfScan")>()),
  matchShelfCandidates: vi.fn(async (candidates: unknown[]) =>
    candidates.map((c) => ({ ...(c as object), suggestions: [], inCatalog: null, topIsSameBook: false })),
  ),
  readShelfPhoto: vi.fn(),
}));

import { POST } from "./route";
import { readShelfPhoto, ShelfScanError } from "@/lib/shelfScan";

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const originalKey = process.env.ANTHROPIC_API_KEY;

function post(fields: Record<string, string | Blob>) {
  const body = new FormData();
  for (const [key, value] of Object.entries(fields)) body.set(key, value);
  return POST(new Request("http://localhost/api/shelf-scan", { method: "POST", body }));
}

beforeEach(() => {
  vi.mocked(readShelfPhoto).mockReset();
});
afterEach(() => {
  if (originalKey === undefined) delete process.env.ANTHROPIC_API_KEY;
  else process.env.ANTHROPIC_API_KEY = originalKey;
});

describe("POST /api/shelf-scan", () => {
  it("looks up a typed list", async () => {
    const response = await post({ lines: "Circe by Madeline Miller\nDune" });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.matches.map((m: { title: string }) => m.title)).toEqual(["Circe", "Dune"]);
  });

  it("says when a typed list is over the limit", async () => {
    const lines = Array.from({ length: 23 }, (_, i) => `Book number ${i}`).join("\n");
    const body = await (await post({ lines })).json();
    expect(body.matches).toHaveLength(20);
    expect(body.notice).toMatch(/other 3/);
  });

  it("turns away an empty request", async () => {
    expect((await post({ lines: "  " })).status).toBe(400);
  });

  it("says photo reading is off without a key, and calls nothing", async () => {
    delete process.env.ANTHROPIC_API_KEY;
    const response = await post({ photo: new Blob([JPEG], { type: "image/jpeg" }) });
    expect(response.status).toBe(503);
    expect(readShelfPhoto).not.toHaveBeenCalled();
  });

  it("refuses a file that isn't really a photo", async () => {
    process.env.ANTHROPIC_API_KEY = "sk-test";
    const response = await post({ photo: new Blob(["<html>"], { type: "image/jpeg" }) });
    expect(response.status).toBe(400);
    expect(readShelfPhoto).not.toHaveBeenCalled();
  });

  it("reads a photo with its sniffed type", async () => {
    process.env.ANTHROPIC_API_KEY = "sk-test";
    vi.mocked(readShelfPhoto).mockResolvedValue([{ title: "Circe", author: "", confidence: "high" }]);
    const response = await post({ photo: new Blob([JPEG], { type: "image/png" }) });
    expect(response.status).toBe(200);
    expect(vi.mocked(readShelfPhoto).mock.calls[0][1]).toBe("image/jpeg");
    expect((await response.json()).matches).toHaveLength(1);
  });

  it("passes on the reader's plain error message", async () => {
    process.env.ANTHROPIC_API_KEY = "sk-test";
    vi.mocked(readShelfPhoto).mockImplementation(() => {
      throw new ShelfScanError("The photo couldn't be read.");
    });
    const response = await post({ photo: new Blob([JPEG], { type: "image/jpeg" }) });
    expect(response.status).toBe(502);
    expect((await response.json()).error).toBe("The photo couldn't be read.");
  });

  it("returns a notice when no titles were found", async () => {
    process.env.ANTHROPIC_API_KEY = "sk-test";
    vi.mocked(readShelfPhoto).mockResolvedValue([]);
    const body = await (await post({ photo: new Blob([JPEG], { type: "image/jpeg" }) })).json();
    expect(body.matches).toEqual([]);
    expect(body.notice).toBeTruthy();
  });
});

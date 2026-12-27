import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@/lib/quoteScan", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/quoteScan")>()),
  readPagePhoto: vi.fn(),
}));

import { POST } from "./route";
import { readPagePhoto, QuoteScanError } from "@/lib/quoteScan";

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const originalKey = process.env.ANTHROPIC_API_KEY;

function post(fields: Record<string, string | Blob>) {
  const body = new FormData();
  for (const [key, value] of Object.entries(fields)) body.set(key, value);
  return POST(new Request("http://localhost/api/quote-scan", { method: "POST", body }));
}

beforeEach(() => {
  vi.mocked(readPagePhoto).mockReset();
  process.env.ANTHROPIC_API_KEY = "test-key";
});
afterEach(() => {
  if (originalKey === undefined) delete process.env.ANTHROPIC_API_KEY;
  else process.env.ANTHROPIC_API_KEY = originalKey;
});

describe("POST /api/quote-scan", () => {
  it("says photo reading is off without a key, and calls nothing", async () => {
    delete process.env.ANTHROPIC_API_KEY;
    const response = await post({ photo: new Blob([JPEG], { type: "image/jpeg" }) });
    expect(response.status).toBe(503);
    expect(readPagePhoto).not.toHaveBeenCalled();
  });

  it("turns away a missing photo or one that isn't an image", async () => {
    expect((await post({})).status).toBe(400);
    const pdf = new Blob([new TextEncoder().encode("%PDF-1.7")], { type: "image/jpeg" });
    expect((await post({ photo: pdf })).status).toBe(400);
    expect(readPagePhoto).not.toHaveBeenCalled();
  });

  it("returns the page reading and saves nothing", async () => {
    const reading = { pageText: "Text.", marked: "", pageNumber: "4", legibility: "clear" };
    vi.mocked(readPagePhoto).mockResolvedValue(reading as never);
    const response = await post({ photo: new Blob([JPEG], { type: "application/octet-stream" }) });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ reading });
    expect(vi.mocked(readPagePhoto).mock.calls[0][1]).toBe("image/jpeg");
  });

  it("says when no text was found", async () => {
    vi.mocked(readPagePhoto).mockResolvedValue({ pageText: "", marked: "", pageNumber: "", legibility: "clear" });
    const body = await (await post({ photo: new Blob([JPEG]) })).json();
    expect(body.notice).toMatch(/No text was found/);
  });

  it("passes on the reader's plain error", async () => {
    vi.mocked(readPagePhoto).mockRejectedValue(new QuoteScanError("The photo reader is busy right now."));
    const response = await post({ photo: new Blob([JPEG]) });
    expect(response.status).toBe(502);
    expect((await response.json()).error).toMatch(/busy/);
  });
});

import { describe, it, expect, vi, afterEach } from "vitest";
import { GET } from "./route";

const originalFetch = global.fetch;

afterEach(() => {
  global.fetch = originalFetch;
  vi.restoreAllMocks();
});

describe("GET /api/book-lookup/editions", () => {
  it("returns 400 for a missing or malformed work id", async () => {
    const fetchMock = vi.fn();
    global.fetch = fetchMock;

    expect((await GET(new Request("http://localhost/api/book-lookup/editions"))).status).toBe(400);
    expect(
      (await GET(new Request("http://localhost/api/book-lookup/editions?work=https://evil.example"))).status,
    ).toBe(400);
    expect(
      (await GET(new Request("http://localhost/api/book-lookup/editions?work=OL1W&offset=-5"))).status,
    ).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns the work's editions", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ entries: [{ title: "Edition", physical_format: "Paperback" }] }),
    } as Response);

    const response = await GET(new Request("http://localhost/api/book-lookup/editions?work=OL1W"));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.editions).toHaveLength(1);
    expect(body.editions[0].format).toBe("PAPERBACK");
    expect(body.nextOffset).toBeNull();
  });
});

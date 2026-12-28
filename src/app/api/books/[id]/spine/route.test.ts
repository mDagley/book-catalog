import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/spineImages", () => ({
  saveSpineFile: vi.fn(),
  SPINE_RETRY_REASON: "retry",
  SPINE_TOOLS_MISSING_REASON: "tools",
}));

import { POST } from "./route";
import { saveSpineFile } from "@/lib/spineImages";

const params = Promise.resolve({ id: "book1" });

function post(fields: Record<string, string | Blob>) {
  const body = new FormData();
  for (const [key, value] of Object.entries(fields)) body.set(key, value);
  return POST(new Request("http://localhost/api/books/book1/spine", { method: "POST", body }), { params });
}

beforeEach(() => {
  vi.mocked(saveSpineFile).mockReset();
});

describe("POST /api/books/[id]/spine (issue #142)", () => {
  it("saves the photo as this book's spine and goes back to its edit page", async () => {
    vi.mocked(saveSpineFile).mockResolvedValue({ ok: true });
    const response = await post({ picture: new File([new Uint8Array([1, 2, 3])], "spine.jpg", { type: "image/jpeg" }) });
    expect(saveSpineFile).toHaveBeenCalledWith("book1", expect.any(File));
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/books/book1/edit?saved=spine#covers");
  });

  it("says nothing was saved when no photo was sent or it couldn't be read", async () => {
    const empty = await post({ picture: "not a file" });
    expect(empty.headers.get("location")).toBe("/books/book1/edit?saved=spine-not-saved#covers");
    expect(saveSpineFile).not.toHaveBeenCalled();

    vi.mocked(saveSpineFile).mockResolvedValue({ reason: "not a picture that can be read" });
    const bad = await post({ picture: new File([new Uint8Array([1])], "x.jpg", { type: "image/jpeg" }) });
    expect(bad.headers.get("location")).toBe("/books/book1/edit?saved=spine-not-saved#covers");
  });

  it("says why when the photo itself wasn't the problem", async () => {
    const file = () => new File([new Uint8Array([1])], "x.jpg", { type: "image/jpeg" });
    vi.mocked(saveSpineFile).mockResolvedValue({ reason: "retry" });
    expect((await post({ picture: file() })).headers.get("location")).toBe("/books/book1/edit?saved=spine-retry#covers");
    vi.mocked(saveSpineFile).mockResolvedValue({ reason: "tools" });
    expect((await post({ picture: file() })).headers.get("location")).toBe(
      "/books/book1/edit?saved=spine-server-error#covers",
    );
  });
});

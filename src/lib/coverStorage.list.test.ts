import { describe, it, expect, vi, beforeEach } from "vitest";

const readdir = vi.hoisted(() => vi.fn());
vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return { ...actual, readdir };
});

import { listStoredCoverFiles } from "@/lib/coverStorage";

function fsError(code: string): NodeJS.ErrnoException {
  return Object.assign(new Error(code), { code });
}

beforeEach(() => {
  readdir.mockReset();
});

describe("listStoredCoverFiles", () => {
  it("lists only cover file names", async () => {
    readdir.mockResolvedValue(["aaaaaaaa-0000-4000-8000-000000000001.jpg", "notes.txt"]);
    const result = await listStoredCoverFiles();
    expect(result.status).toBe("found");
    expect(result.status === "found" && [...result.files]).toEqual(["aaaaaaaa-0000-4000-8000-000000000001.jpg"]);
  });

  it("reports a folder that doesn't exist as missing", async () => {
    readdir.mockImplementation(async () => {
      throw fsError("ENOENT");
    });
    expect(await listStoredCoverFiles()).toEqual({ status: "missing" });
  });

  it("reports any other read error as unreadable, not missing", async () => {
    readdir.mockImplementation(async () => {
      throw fsError("EACCES");
    });
    expect(await listStoredCoverFiles()).toEqual({ status: "unreadable", error: "EACCES" });
  });
});

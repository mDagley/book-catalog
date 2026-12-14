import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";

const TITLE = "Test Public Cover Route";
let uploadsDir: string;
let GET: (req: Request, ctx: { params: Promise<{ filename: string }> }) => Promise<Response>;

beforeAll(async () => {
  uploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), "public-covers-"));
  // The route reads UPLOADS_DIR when its module loads.
  vi.stubEnv("UPLOADS_DIR", uploadsDir);
  ({ GET } = await import("./route"));
});

afterAll(() => {
  vi.unstubAllEnvs();
  fs.rmSync(uploadsDir, { recursive: true, force: true });
});

afterEach(async () => {
  await prisma.physicalCopy.deleteMany({ where: { book: { title: TITLE } } });
  await prisma.book.deleteMany({ where: { title: TITLE } });
});

function call(filename: string) {
  return GET(new Request(`http://localhost/shelf/covers/${filename}`), {
    params: Promise.resolve({ filename }),
  });
}

describe("GET /shelf/covers/[filename]", () => {
  it("serves a cover that a catalog copy uses, cacheable and not indexed", async () => {
    const filename = `${randomUUID()}.jpg`;
    fs.writeFileSync(path.join(uploadsDir, filename), Buffer.from([0xff, 0xd8, 0xff]));
    await prisma.book.create({
      data: { title: TITLE, copies: { create: { format: "PAPERBACK", coverImagePath: filename } } },
    });

    const response = await call(filename);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/jpeg");
    expect(response.headers.get("x-robots-tag")).toBe("noindex");
  });

  it("refuses a file that exists on disk but no listed book uses", async () => {
    const filename = `${randomUUID()}.png`;
    fs.writeFileSync(path.join(uploadsDir, filename), Buffer.from([0x89, 0x50]));

    expect((await call(filename)).status).toBe(404);
  });

  it("refuses path tricks", async () => {
    expect((await call("../.env")).status).toBe(404);
    expect((await call("..%2F.env")).status).toBe(404);
  });
});

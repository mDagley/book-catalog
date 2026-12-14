import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

// The public shelf must read data only through src/lib/publicShelf.ts, whose
// explicit field allow-list is what keeps private details off it, and must
// never offer a way to change anything. This checks the source of every file
// under src/app/shelf so a later edit can't quietly import the private
// catalog helpers or add a form action.
const SHELF_DIR = path.resolve(__dirname);

function shelfSourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return shelfSourceFiles(full);
    return /\.(t|j)sx?$/.test(entry.name) && !/\.test\./.test(entry.name) ? [full] : [];
  });
}

const FORBIDDEN_IMPORTS = [
  "@/lib/prisma",
  "@prisma/client",
  "@/lib/actions",
  "@/lib/search",
  "@/lib/tbrGap",
  "@/lib/books",
  "@/lib/copies",
  "@/lib/stats",
  "@/lib/preorders",
  "@/components/CatalogResultCard",
  "@/components/CoverGridCard",
  "@/components/CoverThumbnail",
  "@/components/RetailerPriceBadge",
];

describe("public shelf sources", () => {
  const files = shelfSourceFiles(SHELF_DIR);

  it("finds the shelf pages", () => {
    expect(files.map((f) => path.relative(SHELF_DIR, f)).sort()).toEqual(
      expect.arrayContaining(["page.tsx", "layout.tsx", path.join("tbr", "page.tsx")]),
    );
  });

  it.each(files.map((f) => [path.relative(SHELF_DIR, f), f]))(
    "%s imports no private data helpers and has no write actions",
    (_name, file) => {
      const source = fs.readFileSync(file, "utf8");
      for (const forbidden of FORBIDDEN_IMPORTS) {
        expect(source).not.toContain(`"${forbidden}`);
      }
      expect(source).not.toMatch(/["']use server["']/);
      expect(source).not.toMatch(/export\s+(async\s+)?function\s+(POST|PUT|PATCH|DELETE)\b/);
      expect(source).not.toMatch(/<form[^>]*method=["']post["']/i);
      expect(source).not.toMatch(/action=\{/);
    },
  );
});

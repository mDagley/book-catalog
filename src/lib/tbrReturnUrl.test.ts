import { describe, expect, it } from "vitest";
import { tbrReturnUrl } from "@/lib/tbrReturnUrl";

describe("tbrReturnUrl", () => {
  it("keeps the search and pending filter and adds the saved code", () => {
    expect(tbrReturnUrl({ q: "Dune", pending: "1", saved: "tbr-removed" })).toBe(
      "/tbr?q=Dune&pending=1&saved=tbr-removed",
    );
  });

  it("drops empty or unknown filter values", () => {
    expect(tbrReturnUrl({ q: "  ", pending: "yes", saved: "tbr-removed" })).toBe(
      "/tbr?saved=tbr-removed",
    );
    expect(tbrReturnUrl({ saved: "tbr-added" })).toBe("/tbr?saved=tbr-added");
  });

  it("encodes search text", () => {
    expect(tbrReturnUrl({ q: "A & B", saved: "tbr-removed" })).toBe("/tbr?q=A+%26+B&saved=tbr-removed");
  });
});

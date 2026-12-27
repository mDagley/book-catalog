import { describe, it, expect } from "vitest";
import { shelfSourceLabel } from "@/components/CuratedShelfView";

describe("shelfSourceLabel", () => {
  it("says where each book on a shelf lives", () => {
    expect(shelfSourceLabel({ source: "book", status: "ON_HOLD", owned: null })).toBe("In your catalog: On Hold");
    expect(shelfSourceLabel({ source: "book", status: null, owned: null })).toBe("In your catalog");
    expect(shelfSourceLabel({ source: "tbr", status: null, owned: false })).toBe("On your TBR: to buy");
    expect(shelfSourceLabel({ source: "tbr", status: null, owned: true })).toBe("On your TBR: owned");
    expect(shelfSourceLabel({ source: "reading", status: "READING", owned: null })).toBe(
      "Reading tracker: Currently Reading",
    );
    expect(shelfSourceLabel({ source: null, status: null, owned: null })).toBe("No longer in the app");
  });
});

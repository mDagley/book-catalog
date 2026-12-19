import { describe, it, expect } from "vitest";
import { ratingStars } from "@/components/ReadingProgressFields";

describe("ratingStars", () => {
  it("renders the given number of filled stars out of 5", () => {
    expect(ratingStars(3)).toBe("★★★☆☆");
  });

  it("renders all filled stars for 5", () => {
    expect(ratingStars(5)).toBe("★★★★★");
  });

  it("renders all empty stars for 0", () => {
    expect(ratingStars(0)).toBe("☆☆☆☆☆");
  });

  it("clamps a rating above 5 instead of throwing", () => {
    expect(ratingStars(999)).toBe("★★★★★");
  });

  it("clamps a negative rating instead of throwing", () => {
    expect(ratingStars(-3)).toBe("☆☆☆☆☆");
  });
});

describe("ratingStars with half stars (#97)", () => {
  it("shows a half star for a half-star rating", () => {
    expect(ratingStars(4.5)).toBe("★★★★½");
    expect(ratingStars(0.5)).toBe("½☆☆☆☆");
  });
});

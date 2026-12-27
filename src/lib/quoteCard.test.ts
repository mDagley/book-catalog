import { describe, it, expect } from "vitest";
import {
  layoutQuote,
  QUOTE_CARD_MAX_FONT,
  QUOTE_CARD_MIN_FONT,
  quoteAttribution,
  quoteCardFileName,
  wrapText,
} from "@/lib/quoteCard";

// Every character is half the font size wide.
const measure = (text: string, size: number) => text.length * size * 0.5;

describe("wrapText", () => {
  it("wraps at the width and keeps the quote's own line breaks", () => {
    expect(wrapText("aa bb cc\ndd", 30, 10, measure)).toEqual(["aa bb", "cc", "dd"]);
    expect(wrapText("one\n\ntwo", 100, 10, measure)).toEqual(["one", "", "two"]);
  });

  it("breaks a word wider than the line across lines", () => {
    expect(wrapText("a supercalifragilistic b", 40, 10, measure)).toEqual(["a", "supercal", "ifragili", "stic b"]);
  });

  it("wraps text with no spaces, such as Japanese, within the width", () => {
    const lines = wrapText("吾輩は猫である。名前はまだ無い。", 40, 10, measure);
    expect(lines.join("")).toBe("吾輩は猫である。名前はまだ無い。");
    for (const line of lines) expect(measure(line, 10)).toBeLessThanOrEqual(40);
  });
});

describe("layoutQuote", () => {
  it("uses the largest size that fits a short quote", () => {
    const layout = layoutQuote("Short and sweet.", { width: 900, height: 600 }, measure);
    expect(layout.fontSize).toBe(QUOTE_CARD_MAX_FONT);
    expect(layout.shortened).toBe(false);
  });

  it("shrinks the text for a longer quote", () => {
    const text = "word ".repeat(120).trim();
    const layout = layoutQuote(text, { width: 900, height: 600 }, measure);
    expect(layout.fontSize).toBeLessThan(QUOTE_CARD_MAX_FONT);
    expect(layout.fontSize).toBeGreaterThanOrEqual(QUOTE_CARD_MIN_FONT);
    expect(layout.lines.length * layout.lineHeight).toBeLessThanOrEqual(600);
    expect(layout.shortened).toBe(false);
  });

  it("keeps a long unbroken quote inside the card's width", () => {
    const layout = layoutQuote("https://example.com/" + "a".repeat(200), { width: 900, height: 600 }, measure);
    for (const line of layout.lines) expect(measure(line, layout.fontSize)).toBeLessThanOrEqual(900);
  });

  it("ends a quote too long for the card with an ellipsis", () => {
    const text = "word ".repeat(2000).trim();
    const layout = layoutQuote(text, { width: 900, height: 600 }, measure);
    expect(layout.shortened).toBe(true);
    expect(layout.fontSize).toBe(QUOTE_CARD_MIN_FONT);
    expect(layout.lines.at(-1)).toMatch(/…$/);
    expect(layout.lines.length * layout.lineHeight).toBeLessThanOrEqual(600);
    for (const line of layout.lines) expect(measure(line, layout.fontSize)).toBeLessThanOrEqual(900);
  });
});

describe("quoteAttribution", () => {
  it("names the book, the author and where it is", () => {
    expect(quoteAttribution({ title: "Circe", author: "Madeline Miller" }, "p. 112")).toBe(
      "— Circe, Madeline Miller · p. 112",
    );
    expect(quoteAttribution({ title: "Circe", author: null }, null)).toBe("— Circe");
  });
});

describe("quoteCardFileName", () => {
  it("makes a safe file name from the title", () => {
    expect(quoteCardFileName("Les Misérables: Volume 1")).toBe("quote-les-miserables-volume-1.png");
    expect(quoteCardFileName("余华")).toBe("quote-card.png");
  });
});

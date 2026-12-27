// Laying out a shareable quote card (issue #109). Pure functions with the
// text measuring passed in, so the browser's canvas does the real measuring
// and the tests can use a fake.

export const QUOTE_CARD_STYLES = {
  aqua: { label: "Aqua", background: "#d8f3ef", ink: "#1f4f4a", accent: "#4fb8ac" },
  peach: { label: "Peach", background: "#fde4d6", ink: "#5a3326", accent: "#f0a07e" },
  lavender: { label: "Lavender", background: "#ebe3fa", ink: "#3d3160", accent: "#a68fdc" },
  paper: { label: "Paper", background: "#fbf7ee", ink: "#3b352c", accent: "#c9b79a" },
} as const;
export type QuoteCardStyle = keyof typeof QUOTE_CARD_STYLES;

export const QUOTE_CARD_SHAPES = {
  square: { label: "Square", width: 1080, height: 1080 },
  tall: { label: "Tall", width: 1080, height: 1350 },
} as const;
export type QuoteCardShape = keyof typeof QUOTE_CARD_SHAPES;

export type Measure = (text: string, fontSize: number) => number;

// Breaks a word wider than the line into pieces that fit, a character at a
// time. Text with no spaces (Chinese or Japanese, a long web address) wraps
// this way instead of running off the card.
function splitWideWord(word: string, maxWidth: number, fontSize: number, measure: Measure): string[] {
  if (measure(word, fontSize) <= maxWidth) return [word];
  const pieces: string[] = [];
  let piece = "";
  for (const char of Array.from(word)) {
    if (piece && measure(piece + char, fontSize) > maxWidth) {
      pieces.push(piece);
      piece = char;
    } else {
      piece += char;
    }
  }
  if (piece) pieces.push(piece);
  return pieces;
}

// Splits text into lines no wider than maxWidth, keeping the quote's own
// line breaks. A word wider than the line is broken across lines.
export function wrapText(text: string, maxWidth: number, fontSize: number, measure: Measure): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    const words = paragraph
      .split(/\s+/)
      .filter(Boolean)
      .flatMap((word) => splitWideWord(word, maxWidth, fontSize, measure));
    if (words.length === 0) {
      lines.push("");
      continue;
    }
    let line = words[0];
    for (const word of words.slice(1)) {
      const next = `${line} ${word}`;
      if (measure(next, fontSize) <= maxWidth) {
        line = next;
      } else {
        lines.push(line);
        line = word;
      }
    }
    lines.push(line);
  }
  return lines;
}

export interface QuoteLayout {
  fontSize: number;
  lineHeight: number;
  lines: string[];
  // True when even the smallest size couldn't fit it all, so the card ends
  // with an ellipsis.
  shortened: boolean;
}

export const QUOTE_CARD_MAX_FONT = 72;
export const QUOTE_CARD_MIN_FONT = 30;

// The largest font size, from QUOTE_CARD_MAX_FONT down, at which the quote
// fits the box. If it doesn't fit even at QUOTE_CARD_MIN_FONT, the lines that
// fit are kept and the last one ends with "…".
export function layoutQuote(
  text: string,
  box: { width: number; height: number },
  measure: Measure,
  lineHeightRatio = 1.35,
): QuoteLayout {
  for (let size = QUOTE_CARD_MAX_FONT; size >= QUOTE_CARD_MIN_FONT; size -= 2) {
    const lines = wrapText(text, box.width, size, measure);
    const lineHeight = Math.round(size * lineHeightRatio);
    if (lines.length * lineHeight <= box.height) {
      return { fontSize: size, lineHeight, lines, shortened: false };
    }
  }
  const fontSize = QUOTE_CARD_MIN_FONT;
  const lineHeight = Math.round(fontSize * lineHeightRatio);
  const all = wrapText(text, box.width, fontSize, measure);
  const max = Math.max(1, Math.floor(box.height / lineHeight));
  const lines = all.slice(0, max);
  // Trim characters off the last line until the ellipsis fits.
  let last = lines[lines.length - 1] ?? "";
  while (last && measure(`${last}…`, fontSize) > box.width) {
    last = Array.from(last).slice(0, -1).join("");
  }
  lines[lines.length - 1] = `${last.replace(/[\s,;:.]+$/, "")}…`;
  return { fontSize, lineHeight, lines, shortened: true };
}

// "— Title, Author · p. 112", the line under the quote.
export function quoteAttribution(entry: { title: string; author: string | null }, location: string | null): string {
  const source = entry.author ? `${entry.title}, ${entry.author}` : entry.title;
  return location ? `— ${source} · ${location}` : `— ${source}`;
}

export function quoteCardFileName(title: string): string {
  const slug = title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `quote-${slug || "card"}.png`;
}

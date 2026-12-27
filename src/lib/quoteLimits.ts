// Limits and tidying for saved quotes (issue #109), with no database import
// so the quote form in the browser can use them too.

export const QUOTE_MAX_LENGTH = 5000;
export const QUOTE_LOCATION_MAX_LENGTH = 100;
export const QUOTE_NOTE_MAX_LENGTH = 1000;

// Tidies what was typed or read from a photo: Windows line ends become plain
// ones, spaces at line ends go, and runs of blank lines shrink to one, so a
// pasted or photo-read quote keeps its paragraphs without stray gaps.
export function tidyQuoteText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/g, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}


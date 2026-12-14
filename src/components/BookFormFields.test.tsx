import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { BookFormFields, BOOK_FIELD_HINTS } from "@/components/BookFormFields";

describe("BookFormFields", () => {
  it("ties each field to its on-screen hint with aria-describedby", () => {
    const html = renderToStaticMarkup(<BookFormFields />);
    for (const field of ["title", "author", "isbn"] as const) {
      expect(html).toContain(`aria-describedby="${field}-hint"`);
      expect(html).toContain(`id="${field}-hint"`);
      expect(html).toContain(BOOK_FIELD_HINTS[field].replace(/'/g, "&#x27;"));
    }
  });
});

interface BookFormFieldsProps {
  defaultTitle?: string;
  defaultAuthor?: string;
  defaultIsbn?: string;
  // Replaces the ISBN label and hint, as on the edit page, where this is
  // the book-level ISBN rather than the one for the copy being added.
  isbnLabel?: string;
  isbnHint?: string;
}

// Each field carries a short hint tied to its input with aria-describedby, so
// screen readers and AI agents driving the form (see /help) get the same
// guidance a person reads on screen: which fields are required and what
// shape each value takes.
export const BOOK_FIELD_HINTS = {
  title: "Required. The title as printed on the book.",
  author: "Optional. The author's name as printed on the book.",
  isbn: "Optional. The 10- or 13-digit number on the back cover or copyright page. Hyphens and spaces are fine.",
} as const;

// The edit page's ISBN field is the book-level ISBN (issue #137): each copy
// has its own ISBN, edited on that copy.
export const BOOK_LEVEL_ISBN_HINT =
  "Optional. Kept from before each copy had its own ISBN, and never used as a print copy's ISBN when it's the ebook's or audiobook's. Change a copy's ISBN on that copy below.";

export function BookFormFields({
  defaultTitle = "",
  defaultAuthor = "",
  defaultIsbn = "",
  isbnLabel = "ISBN",
  isbnHint = BOOK_FIELD_HINTS.isbn,
}: BookFormFieldsProps) {
  const fieldClass =
    "mt-1 w-full rounded-2xl border-2 border-perforation bg-surface px-3 py-2 text-foreground focus:border-accent-strong focus:outline-none focus:ring-2 focus:ring-link";
  const hintClass = "mt-1 text-xs text-foreground-muted";

  return (
    <>
      <div>
        <label htmlFor="title" className="block text-sm font-medium text-foreground">
          Title
        </label>
        <input
          id="title"
          name="title"
          required
          aria-describedby="title-hint"
          defaultValue={defaultTitle}
          className={fieldClass}
        />
        <p id="title-hint" className={hintClass}>
          {BOOK_FIELD_HINTS.title}
        </p>
      </div>
      <div>
        <label htmlFor="author" className="block text-sm font-medium text-foreground">
          Author
        </label>
        <input
          id="author"
          name="author"
          aria-describedby="author-hint"
          defaultValue={defaultAuthor}
          className={fieldClass}
        />
        <p id="author-hint" className={hintClass}>
          {BOOK_FIELD_HINTS.author}
        </p>
      </div>
      <div>
        <label htmlFor="isbn" className="block text-sm font-medium text-foreground">
          {isbnLabel}
        </label>
        <input
          id="isbn"
          name="isbn"
          aria-describedby="isbn-hint"
          defaultValue={defaultIsbn}
          className={`${fieldClass} font-mono`}
        />
        <p id="isbn-hint" className={hintClass}>
          {isbnHint}
        </p>
      </div>
    </>
  );
}

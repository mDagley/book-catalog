export const FORMAT_OPTIONS = [
  { value: "HARDCOVER", label: "Hardcover" },
  { value: "PAPERBACK", label: "Paperback" },
  { value: "MASS_MARKET", label: "Mass Market" },
  { value: "OTHER", label: "Other" },
] as const;

export const FORMAT_LABELS: Record<string, string> = Object.fromEntries(
  FORMAT_OPTIONS.map((opt) => [opt.value, opt.label]),
);

// Short hints tied to each input with aria-describedby (same idea as
// BOOK_FIELD_HINTS in BookFormFields), so screen readers and AI agents using
// the form get the guidance a person reads on screen.
export const COPY_FIELD_HINTS = {
  format: "Required. The physical format of this copy. Ebooks and audiobooks aren't added here; they come in from syncing.",
  publisher: "Optional. The publisher of this edition.",
  publishYear: "Optional. Four digits, for example 2019.",
  specialNotes: "Optional. Anything special about this copy, like signed or first edition.",
  edition:
    "Optional. Which edition this is, in a word or two, like Leatherbound, FairyLoot or UK. On the bookshelf, a series you own in two editions stands as one run for each edition.",
} as const;

interface CopyFormFieldsProps {
  defaultFormat?: string;
  defaultPublisher?: string;
  defaultPublishYear?: string;
  defaultSpecialNotes?: string;
  // Shows an ISBN field for this copy's own edition. Off by default because
  // the add-book and scan forms already ask for the ISBN once, at the book
  // level, and pass it to the copy themselves.
  showIsbn?: boolean;
  defaultIsbn?: string;
  // Shows the Edition field (issue #166). Off by default; the forms whose
  // save reads it turn it on.
  showEdition?: boolean;
  defaultEdition?: string;
  // Distinguishes this instance's field ids from any other CopyFormFields
  // rendered on the same page (e.g. one section per physical copy on the
  // consolidated book edit page) -- without it, every instance would emit
  // the same id="format" etc., which is invalid HTML and breaks label
  // association for every instance after the first. Empty by default so
  // the single-instance callers (AddCopyForm) keep their existing ids
  // unchanged.
  idPrefix?: string;
}

export function CopyFormFields({
  defaultFormat = "",
  defaultPublisher = "",
  defaultPublishYear = "",
  defaultSpecialNotes = "",
  showIsbn = false,
  defaultIsbn = "",
  showEdition = false,
  defaultEdition = "",
  idPrefix = "",
}: CopyFormFieldsProps) {
  const fieldId = (name: string) => (idPrefix ? `${idPrefix}-${name}` : name);
  const fieldClass =
    "mt-1 w-full rounded-2xl border-2 border-perforation bg-surface px-3 py-2 text-foreground focus:border-accent-strong focus:outline-none focus:ring-2 focus:ring-link";
  const hintClass = "mt-1 text-xs text-foreground-muted";
  const hint = (name: keyof typeof COPY_FIELD_HINTS) => (
    <p id={fieldId(`${name}-hint`)} className={hintClass}>
      {COPY_FIELD_HINTS[name]}
    </p>
  );

  return (
    <>
      <div>
        <label htmlFor={fieldId("format")} className="block text-sm font-medium text-foreground">
          Format
        </label>
        <select
          id={fieldId("format")}
          name="format"
          required
          aria-describedby={fieldId("format-hint")}
          defaultValue={defaultFormat}
          className={fieldClass}
        >
          <option value="">Select a format</option>
          {FORMAT_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        {hint("format")}
      </div>
      {showEdition && (
        <div>
          <label htmlFor={fieldId("edition")} className="block text-sm font-medium text-foreground">
            Edition
          </label>
          <input
            id={fieldId("edition")}
            name="edition"
            maxLength={60}
            aria-describedby={fieldId("edition-hint")}
            defaultValue={defaultEdition}
            className={fieldClass}
          />
          {hint("edition")}
        </div>
      )}
      <div>
        <label htmlFor={fieldId("publisher")} className="block text-sm font-medium text-foreground">
          Publisher
        </label>
        <input
          id={fieldId("publisher")}
          name="publisher"
          aria-describedby={fieldId("publisher-hint")}
          defaultValue={defaultPublisher}
          className={fieldClass}
        />
        {hint("publisher")}
      </div>
      <div>
        <label htmlFor={fieldId("publishYear")} className="block text-sm font-medium text-foreground">
          Publish Year
        </label>
        <input
          id={fieldId("publishYear")}
          name="publishYear"
          type="number"
          aria-describedby={fieldId("publishYear-hint")}
          defaultValue={defaultPublishYear}
          className={`${fieldClass} font-mono`}
        />
        {hint("publishYear")}
      </div>
      <div>
        <label htmlFor={fieldId("specialNotes")} className="block text-sm font-medium text-foreground">
          Special Notes
        </label>
        <textarea
          id={fieldId("specialNotes")}
          name="specialNotes"
          aria-describedby={fieldId("specialNotes-hint")}
          defaultValue={defaultSpecialNotes}
          className={fieldClass}
        />
        {hint("specialNotes")}
      </div>
      {showIsbn && (
        <div>
          <label htmlFor={fieldId("isbn")} className="block text-sm font-medium text-foreground">
            ISBN of this edition
          </label>
          <input
            id={fieldId("isbn")}
            name="isbn"
            inputMode="numeric"
            defaultValue={defaultIsbn}
            aria-describedby={fieldId("isbn-hint")}
            className={`${fieldClass} font-mono`}
          />
          <p id={fieldId("isbn-hint")} className="mt-1 text-xs text-foreground-muted">
            Optional. Each edition you own can have its own ISBN.
          </p>
        </div>
      )}
    </>
  );
}

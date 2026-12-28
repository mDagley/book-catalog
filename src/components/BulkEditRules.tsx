import { CLEAR_WORD, EDITABLE_COLUMNS, ID_REASON, LOCKED_COLUMNS } from "@/lib/bulkEditFields";
import { DECOR_EDITABLE_COLUMNS, DECOR_LOCKED_COLUMNS } from "@/lib/decorBulkEdit";
import { DECOR_SIZES } from "@/lib/decorAssets";

// The bulk edit's rules, shown on its page and on the help page so the two
// can't drift apart.
export function BulkEditRules({ listClass }: { listClass: string }) {
  return (
    <>
      <p>
        Rows are matched by their <code>id</code>, never by title, so each row only changes the book
        it came from. {ID_REASON}
      </p>
      <p>
        These columns can be changed: <code>{EDITABLE_COLUMNS.join(", ")}</code>. A cell that says
        what the book already has changes nothing, so the whole download can be brought back with
        just a few cells edited. A blank cell changes nothing, and a column left out of the file is
        left alone. To empty a field, type <code>{CLEAR_WORD}</code> in its cell.
      </p>
      <ul className={listClass}>
        <li>
          <code>status</code>: To Read, Reading, Read, Did Not Finish or On Hold. <code>rating</code>: 0.5
          to 5 in half steps. Both then stay as set, whatever the sync says.
        </li>
        <li>
          <code>finished_date</code>: YYYY-MM-DD (a spreadsheet&apos;s M/D/YYYY works too). A date that
          comes from Audiobookshelf can&apos;t be cleared here.
        </li>
        <li>
          <code>isbn</code> and <code>print_isbns</code>: an ISBN already on another book is refused.
          <code> print_isbns</code> can be changed when the book has one print copy; with more, use the
          book&apos;s own page or Copy ISBNs. Format the column as text so the spreadsheet doesn&apos;t
          turn ISBNs into numbers.
        </li>
        <li>
          <code>genre</code>, <code>themes</code>, <code>tags</code>: themes and tags separated by
          semicolons or commas, spelled as on other books. A new genre or themes works the category
          out again, unless the category was set by hand.
        </li>
        <li>
          <code>category</code>: one of your categories, <code>auto</code> (back to the one its genre
          points to) or <code>none</code>. Another category sets it by hand.
        </li>
        <li>
          <code>series</code> and <code>series_position</code>: a position needs a series name.
        </li>
      </ul>
      <p>These columns are locked, and a changed cell in one is refused while the rest of its row goes through:</p>
      <ul className={listClass}>
        {Object.entries(LOCKED_COLUMNS).map(([column, reason]) => (
          <li key={column}>
            <code>{column}</code>: {reason}
          </li>
        ))}
      </ul>
    </>
  );
}

// The decor bulk edit's rules, shown on the bulk edit page and the help page.
export function DecorBulkEditRules({ listClass }: { listClass: string }) {
  return (
    <>
      <p>
        The Decor download lists the pictures you uploaded (the built-in pieces have nothing to
        edit). Rows are matched by <code>id</code>, which can&apos;t be changed. The same cell rules
        apply: a cell as the picture already has it or a blank cell changes nothing, and{" "}
        <code>{CLEAR_WORD}</code> empties a field.
      </p>
      <p>
        These columns can be changed: <code>{DECOR_EDITABLE_COLUMNS.join(", ")}</code>.
      </p>
      <ul className={listClass}>
        <li>
          <code>name</code>: up to 60 characters. <code>size</code>: {DECOR_SIZES.join(", ")}.{" "}
          <code>on_shelf</code>: yes or no.
        </li>
        <li>
          <code>tags</code>: theme tags such as <code>cozy</code> or <code>bookend</code>, separated by
          semicolons or commas.
        </li>
        <li>
          <code>goes_with_categories</code>, <code>goes_with_authors</code>,{" "}
          <code>goes_with_series</code>, <code>goes_with_books</code>: what the picture stands beside,
          separated by semicolons (an author can hold a comma). Categories must be your own
          categories.
        </li>
      </ul>
      <ul className={listClass}>
        {Object.entries(DECOR_LOCKED_COLUMNS).map(([column, reason]) => (
          <li key={column}>
            <code>{column}</code> is locked: {reason}
          </li>
        ))}
      </ul>
    </>
  );
}

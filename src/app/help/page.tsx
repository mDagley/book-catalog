import type { Metadata } from "next";
import Link from "next/link";
import { BulkEditRules, CopyBulkEditRules, DecorBulkEditRules } from "@/components/BulkEditRules";
import { NO_TAG } from "@/lib/tagFields";
import { NO_CATEGORY } from "@/lib/categoryRules";
import { BOOK_FIELD_HINTS } from "@/components/BookFormFields";
import { COPY_FIELD_HINTS, FORMAT_OPTIONS } from "@/components/CopyFormFields";
import { SAVED_MESSAGES } from "@/components/SavedNotice";
import {
  PREORDER_FIELD_HINTS,
  PREORDER_FORMAT_OPTIONS,
  PREORDER_STATUS_LABELS,
} from "@/lib/preorderFields";
import {
  IMPORT_MAX_ROWS,
  READING_FIELD_HINTS,
  READING_SOURCE_OPTIONS,
  READING_STATUS_OPTIONS,
} from "@/lib/readingTrackerFields";
import { BULK_DATE_MIN, DIVERSITY_FIELD_HINTS } from "@/lib/diversityFields";
import { EXPORT_DESCRIPTIONS, EXPORT_LISTS } from "@/lib/csvExport";
import {
  PROGRESS_FIELD_HINTS,
  PROGRESS_FORMAT_LABELS,
  PROGRESS_FORMAT_OPTIONS,
  PROGRESS_UNIT_LABELS,
  PROGRESS_UNITS_BY_FORMAT,
} from "@/lib/formatProgressFields";
import { SHORT_LIST_LIMIT } from "@/lib/curatedShelves";
import { TBR_PAGE_SIZE } from "@/lib/tbrPages";
import { SHELF_FIELD_HINTS } from "@/components/ShelfDetailsFields";

export const metadata: Metadata = {
  title: "How to use this site · Book Catalog",
  description:
    "How to find, add and update books, preorders and the reading tracker in this catalog, written for people and for AI agents that use the site on the owner's behalf.",
};

// A plain-text guide to the site's forms, written so an AI agent driving a
// browser on the owner's behalf (or a person new to the app) can add and
// update books without guessing. It sits behind the same login as every
// other page; it adds no new way in and describes no hidden endpoints.
//
// The field descriptions are pulled from the same constants the forms render
// as on-screen hints, so this page can't drift out of step with the forms.

const sectionClass = "space-y-2";
const h2Class = "section-title font-display text-lg font-medium text-foreground-strong";
const listClass = "list-disc space-y-1 pl-5";

function FieldList({ fields }: { fields: { name: string; label: string; hint: string }[] }) {
  return (
    <dl className="space-y-2">
      {fields.map((field) => (
        <div key={field.name}>
          <dt className="font-medium text-foreground-strong">
            {field.label} <span className="font-mono text-xs text-foreground-muted">(name=&quot;{field.name}&quot;)</span>
          </dt>
          <dd className="text-foreground-muted">{field.hint}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function HelpPage() {
  return (
    <main className="mx-auto max-w-2xl space-y-6 p-4 text-sm">
      <div className="space-y-2">
        <h1 className="page-title font-hand text-4xl text-foreground-strong">
          How to use this site
        </h1>
        <p>
          This is a private catalog of the books the owner has: physical copies, ebooks and
          audiobooks. This page explains how to find, add and update books. It is written for
          people and for AI agents that use the site on the owner&apos;s behalf, through the same
          pages and forms a person uses.
        </p>
        <p>
          There is no API for agents. Use the pages below. To read a whole list at once, use the
          CSV downloads described under &quot;Download the whole catalog, TBR or reading
          tracker&quot;. Every page needs the owner&apos;s
          password; the owner signs in, or types the password themselves. Never ask for the password
          in a chat.
        </p>
        <p>
          The one exception is the read-only shelf at <code>/shelf</code> (and its to-read list at{" "}
          <code>/shelf/tbr</code>), which anyone with the link can view without the password. It
          shows titles, authors, covers, formats, read status and ratings, and nothing can be changed
          there. To add or update books, use the pages below.
        </p>
      </div>

      <section className={sectionClass} aria-labelledby="getting-around">
        <h2 id="getting-around" className={h2Class}>
          Getting around
        </h2>
        <p>
          On a computer, the aqua bar at the top of every page has five menus (Catalog, To read,
          Reading, Bookshelf, Tools) and an <strong>+ Add</strong> menu with every page that adds
          something. On a phone or tablet, a tab bar at the bottom of the screen has{" "}
          <strong>Home</strong>, <strong>Reading</strong>, <strong>Add</strong>,{" "}
          <strong>To read</strong> and <strong>More</strong>; More opens every menu page and Log out.
          Both hold the same pages as ordinary links.
        </p>
        <p>
          Before a search, the home page shows the books marked Currently Reading under{" "}
          <strong>Reading now</strong>, each with <strong>Update progress</strong>,{" "}
          <strong>Add a quote</strong> and <strong>Finished</strong> buttons, and a{" "}
          <strong>Needs you</strong> list: books to rate, groups of duplicate catalog books and preorder
          candidates, each with how many are waiting (a list with none waiting is left out), plus
          links to the Duplicates page (when no catalog duplicates are counted, since it also checks
          TBR books) and Missing covers, which have no count there.
        </p>
      </section>

      <section className={sectionClass} aria-labelledby="before-you-add">
        <h2 id="before-you-add" className={h2Class}>
          Before you add a book, check whether it is already here
        </h2>
        <ol className="list-decimal space-y-1 pl-5">
          <li>
            Go to the <Link href="/" className="text-link underline">home page</Link> and type the
            title into the search box labelled &quot;Do I already own this?&quot;, then press Search.
            Before a search, the home page lists the most recently added books under
            &quot;Recently added&quot;. That list is not a search result, so search every time.
          </li>
          <li>
            If the book is listed, open it and use <strong>+ Add a copy</strong> for another
            physical copy, or <strong>Edit</strong> to fix its details. Don&apos;t add it again.
          </li>
          <li>If the page says &quot;No matches found.&quot;, add it as below.</li>
        </ol>
      </section>

      <section className={sectionClass} aria-labelledby="add-a-book">
        <h2 id="add-a-book" className={h2Class}>
          Add a book
        </h2>
        <p>
          Open <Link href="/books/new" className="text-link underline">/books/new</Link> (&quot;Add a
          Book&quot;). It adds the book together with one physical copy. Fill in the fields, then press{" "}
          <strong>Save</strong>.
        </p>
        <FieldList
          fields={[
            { name: "title", label: "Title", hint: BOOK_FIELD_HINTS.title },
            { name: "author", label: "Author", hint: BOOK_FIELD_HINTS.author },
            { name: "isbn", label: "ISBN", hint: BOOK_FIELD_HINTS.isbn },
            { name: "format", label: "Format", hint: COPY_FIELD_HINTS.format },
            { name: "publisher", label: "Publisher", hint: COPY_FIELD_HINTS.publisher },
            { name: "publishYear", label: "Publish Year", hint: COPY_FIELD_HINTS.publishYear },
            { name: "specialNotes", label: "Special Notes", hint: COPY_FIELD_HINTS.specialNotes },
          ]}
        />
        <p>Format is a dropdown with these choices:</p>
        <ul className={listClass}>
          {FORMAT_OPTIONS.map((opt) => (
            <li key={opt.value}>
              {opt.label} <span className="font-mono text-xs text-foreground-muted">({opt.value})</span>
            </li>
          ))}
        </ul>
        <p>Good to know:</p>
        <ul className={listClass}>
          <li>
            If a book with the same ISBN is already in the catalog, the copy is added to that book
            instead of making a new one.
          </li>
          <li>
            A title written like &quot;The Fifth Season (The Broken Earth, #1)&quot; fills in the
            series name and number on its own.
          </li>
          <li>
            The <Link href="/books/scan" className="text-link underline">scan page</Link> adds a book
            from its barcode with a camera. Agents without a camera should use /books/new.
          </li>
          <li>
            <Link href="/books/shelf-scan" className="text-link underline">Add a shelf of books</Link>{" "}
            (/books/shelf-scan) adds several at once from a photo of their spines, or from a typed list
            with one book per line (&quot;Title by Author&quot;). Every match is shown to check, and
            only the ticked books are added. Reading photos needs ANTHROPIC_API_KEY on the server; the
            typed list works without it.
          </li>
        </ul>
      </section>

      <section className={sectionClass} aria-labelledby="update-a-book">
        <h2 id="update-a-book" className={h2Class}>
          Update a book
        </h2>
        <ul className={listClass}>
          <li>
            Find the book from the home page search or{" "}
            <Link href="/books" className="text-link underline">All Books</Link>, and open it. Its page
            is /books/ followed by the book&apos;s id.
          </li>
          <li>
            The <strong>Edit</strong> button at the top of a book&apos;s page (named &quot;Edit book
            details&quot;) opens its edit page. There, each part saves on its own:
            the book&apos;s title, author and ISBN; its series name and position in the series; its
            read status, rating and read date; its genre, themes and language; and each copy. Each part has
            its own Save button.
          </li>
          <li>
            Read status follows Audiobookshelf listening, and only ever moves forward (to read, then
            reading, then read). Saving read status by hand stops Audiobookshelf from changing it,
            until someone presses &quot;Let Audiobookshelf manage this again&quot;. Rating is set by
            hand only. Statuses and ratings that came from Goodreads before its sync ended in
            October 2026 stay as they are.
          </li>
          <li>
            The statuses are To Read, Reading, Read, Did Not Finish and On Hold. Did Not Finish and
            On Hold are set by hand only. More listening in Audiobookshelf doesn&apos;t change them,
            but finishing the book there moves it to Read.
          </li>
          <li>
            Read date (a date field, name=&quot;finishedOn&quot;) is when the book was read. Left
            blank, the date the book was finished in Audiobookshelf is used, when there is one. The{" "}
            <Link href="/stats" className="text-link underline">Stats page</Link> counts finished
            books by year and month from it. Its{" "}
            <Link href="/covers" className="text-link underline">Missing covers</Link> page counts
            books and to-buy rows with no cover, grouped by why, and changes nothing. From there,{" "}
            <Link href="/covers/backfill" className="text-link underline">Find covers by title</Link>{" "}
            searches Open Library for books with no ISBN and saves only the covers you tick, and{" "}
            <Link href="/covers/isbns" className="text-link underline">Fill in ISBNs</Link> takes a
            spreadsheet of ISBNs so the cover lookup can find the rest. Genre, themes and
            language (name=&quot;genre&quot;, name=&quot;themes&quot; and name=&quot;language&quot;)
            are free text, saved together with one Save button. See{" "}
            <a href="#tags" className="text-link underline">Genres and themes</a>.
          </li>
          <li>
            <strong>+ Add a copy</strong> on the book&apos;s page adds another physical copy, using
            the same Format, Publisher, Publish Year and Special Notes fields as above, plus an ISBN
            field (name=&quot;isbn&quot;) for that copy&apos;s own edition. Each edition keeps its own
            ISBN, so a book can list several, and a search by any of them finds the book. A print
            copy can&apos;t take the book&apos;s ebook or audiobook ISBN. The{" "}
            <Link href="/isbns" className="text-link underline">Copy ISBNs</Link> page lists books
            whose ISBNs need a look (a book-level ISBN on none of its copies, or a print copy with the
            audiobook&apos;s or ebook&apos;s ISBN), offers every print copy as a spreadsheet
            (id, title, author, format, publisher, publish_year, isbn, plus the book&apos;s other
            ISBNs), and takes the file back with each copy&apos;s own ISBN in the isbn column. Only the
            id and isbn columns are read.
          </li>
          <li>
            Ebook and audiobook copies show what Audiobookshelf has for them: the edition&apos;s ISBN,
            the narrator of an audiobook, and how far the owner has read or listened. A book with
            listening history also lists its recent Audiobookshelf listening sessions. These come in
            with the Audiobookshelf sync and can&apos;t be edited here, except each copy&apos;s cover.
          </li>
        </ul>
      </section>

      <section className={sectionClass} aria-labelledby="tbr">
        <h2 id="tbr" className={h2Class}>
          Add a book to buy (TBR)
        </h2>
        <p>
          For a book the owner wants to read but doesn&apos;t own yet, use{" "}
          <Link href="/tbr/new" className="text-link underline">/tbr/new</Link> (&quot;Add a Book to
          Buy&quot;), not /books/new. It has the same Title, Author and ISBN fields, an optional
          Priority (High, Medium or Low, name=&quot;priority&quot;), then an{" "}
          <strong>Add to TBR</strong> button. Each book on the TBR page has a Priority menu with its
          own Save button to change it later. The book shows on the{" "}
          <Link href="/tbr" className="text-link underline">TBR page</Link> until a matching book is
          added to the catalog, or the owner takes it off with its <strong>Remove</strong> button. Books
          that came from the owner&apos;s Goodreads to-read shelf stay there too; the Goodreads sync
          ended in October 2026, when Goodreads retired its shelf feeds.
        </p>
        <p>
          The TBR page shows {TBR_PAGE_SIZE} books at a time, with <strong>Previous</strong> and{" "}
          <strong>Next</strong> links and a line such as &quot;Showing 51–100 of 800 books&quot;
          (<code>?page=2</code> for the second page). Search, filters and grouping cover the whole
          list; the letter or genre links jump to the page where that group starts. To find one book,
          search for it rather than paging through.
        </p>
        <p>
          <strong>Release dates and Coming Soon.</strong> Each TBR book has a{" "}
          <strong>Release date</strong> box (name=&quot;releaseDate&quot;, a YYYY-MM-DD date) with its
          own Save button, and /tbr/new has the same optional field. Leave it empty to clear a date.{" "}
          <Link href="/tbr/coming-soon" className="text-link underline">/tbr/coming-soon</Link> lists
          every not-yet-owned TBR book whose release date is today or later, earliest first and grouped
          by month, with how many days until each comes out. Open preorders with a future release date
          are listed too; a TBR book with a preorder shows once, with its preorder status. A book drops
          off the list the day after its release date. The page also says how many TBR books have no
          release date yet.
        </p>
      </section>

      <section className={sectionClass} aria-labelledby="preorders">
        <h2 id="preorders" className={h2Class}>
          Track a preorder
        </h2>
        <p>
          The site only records preorders. It never places an order or pays for anything. A preorder
          moves through these statuses:{" "}
          {Object.values(PREORDER_STATUS_LABELS).join(", ")}. Nothing is added to the catalog until a
          preorder is marked received. Preorders never show on the public shelf.
        </p>
        <ol className="list-decimal space-y-1 pl-5">
          <li>
            <strong>Flag a candidate</strong> (a book the owner wants to preorder but hasn&apos;t
            ordered): on the <Link href="/tbr" className="text-link underline">TBR page</Link>, press{" "}
            <strong>Flag as preorder candidate</strong> on the book&apos;s row. That button shows only
            for a book whose <strong>Release date</strong> (set on the row, or when adding the book)
            is after today; a book with no release date shows just the date box until one is saved.
            The flag copies the release date onto the candidate. The same button is on a
            catalog book&apos;s page, for example for a new edition. For a book that is in neither
            place, use <Link href="/preorders/new" className="text-link underline">/preorders/new</Link>{" "}
            and leave Status at Candidate. <strong>Unflag</strong> takes the flag back off.
          </li>
          <li>
            <strong>Convert it to a preorder</strong> once it is ordered: open it from{" "}
            <Link href="/preorders/candidates" className="text-link underline">
              /preorders/candidates
            </Link>{" "}
            (&quot;Convert to a preorder&quot;), set Status to Ordered, fill in the order details
            below and press <strong>Save</strong>. Later, set Status to Shipped, or Cancelled if the
            order won&apos;t come.
          </li>
          <li>
            <strong>Receive it</strong> when it arrives: on{" "}
            <Link href="/preorders" className="text-link underline">/preorders</Link> (active
            preorders, earliest release first, with the total committed), press{" "}
            <strong>Mark received</strong> on its card, or open it and press the same button there. That adds an owned physical copy with the preorder&apos;s
            format and notes, and moves the preorder to{" "}
            <Link href="/preorders/history" className="text-link underline">/preorders/history</Link>.
            Set the Format first; a Comic issue becomes an &quot;Other&quot; copy marked &quot;Comic
            issue&quot;.
          </li>
        </ol>
        <p>The preorder form&apos;s fields:</p>
        <FieldList
          fields={[
            { name: "title", label: "Title", hint: PREORDER_FIELD_HINTS.title },
            { name: "author", label: "Author", hint: PREORDER_FIELD_HINTS.author },
            { name: "isbn", label: "ISBN", hint: PREORDER_FIELD_HINTS.isbn },
            { name: "status", label: "Status", hint: PREORDER_FIELD_HINTS.status },
            { name: "store", label: "Store", hint: PREORDER_FIELD_HINTS.store },
            { name: "orderNumber", label: "Order number", hint: PREORDER_FIELD_HINTS.orderNumber },
            { name: "orderDate", label: "Order date", hint: PREORDER_FIELD_HINTS.orderDate },
            {
              name: "priceCents",
              label: "Price paid (total, including shipping)",
              hint: PREORDER_FIELD_HINTS.priceCents,
            },
            { name: "format", label: "Format", hint: PREORDER_FIELD_HINTS.format },
            { name: "releaseDate", label: "Release date", hint: PREORDER_FIELD_HINTS.releaseDate },
            { name: "notes", label: "Notes", hint: PREORDER_FIELD_HINTS.notes },
          ]}
        />
        <p>
          Dates are date fields (YYYY-MM-DD). Format is a dropdown with these choices:{" "}
          {PREORDER_FORMAT_OPTIONS.map((opt) => `${opt.label} (${opt.value})`).join(", ")}.
        </p>
      </section>

      <section className={sectionClass} aria-labelledby="series">
        <h2 id="series" className={h2Class}>
          See where the owner stands in each series
        </h2>
        <p>
          <Link href="/series" className="text-link underline">/series</Link> lists every series in
          the catalog in reading order, grouped as In progress, Not started and Finished. Each series
          shows how many of its catalog books are read (&quot;3 of 5 read&quot; counts only the books
          in the catalog), the book being read now, the next unread book after the furthest one the
          owner got to, the books skipped (not read and earlier than a book that is read, being read,
          on hold or not finished) and the average rating where books are rated. A book counts as read
          when its own status or a linked reading tracker entry says Read. The page only reads; to put
          a book in a series or change its number, use the book&apos;s edit page. A book&apos;s page
          links to its series with <strong>Series progress</strong>.
        </p>
      </section>

      <section className={sectionClass} aria-labelledby="bookshelf">
        <h2 id="bookshelf" className={h2Class}>
          Look at the catalog as a decorated bookshelf
        </h2>
        <p>
          <Link href="/bookshelf" className="text-link underline">/bookshelf</Link> shows catalog books
          standing spine out on shelves, 120 to a shelf page, in sections with decor pieces scattered
          between the books. A book with a spine photo shows it; others get a spine colored from their
          cover picture (or a soft color when they have none), with the whole title written along it,
          the spine as wide as the title needs. About one book in twelve with a cover picture faces out
          as a display copy, showing its cover, but never one held up by bookends: those always stand
          spine out. Set as default, next to Show these books, saves the
          Show, Format and Arrange by choices as the view the bookshelf opens on, on every device; Go
          back to the built-in view undoes it. A filter named in the address (like ?sort=category)
          still wins over the default for that filter.{" "}
          <Link href="/bookshelf/spines" className="text-link underline">/bookshelf/spines</Link> takes
          spine photos in a batch: download the spines list, name each photo with its book&apos;s id
          (anything after the id and a space, dash, underscore or dot is ignored), and upload up to 40
          at a time; a photo wider than tall is turned upright, and a new photo replaces the old one.
          Each book is a link named with the book&apos;s title and author, plus
          &quot;reading now&quot; for a book being read. <strong>Show</strong> picks All books,
          Reading now, Read, Not read yet or Favorites (rated 4½ stars or more); <strong>Format</strong>{" "}
          narrows the shelf to books with a copy of one kind (Print of any kind, Hardcover, Paperback,
          Mass market paperback, Ebook or Audiobook), and a book with several copies shows when any of
          them matches; <strong>Arrange
          by</strong> picks Author (by last name, each series in order), Genre, Title or Newest added
          first. Press <strong>Show these books</strong> to apply them. The shelf only reads books.
        </p>
        <p>
          Each section has a small label plaque hanging on the front edge of the shelf under its
          first book; it takes no room on the shelf, a long name ends in &quot;...&quot; (point at it
          to see it whole), and a screen reader reads it as &quot;Section:&quot; and its name.
          Arranged by author, a series or an author with 3 or more books on the page gets its own
          section and smaller groups share an unnamed run; arranged by genre, each top-level genre is
          one section (&quot;Action &amp; Adventure / Epic / Dragons&quot; stands under Action &amp;
          Adventure, with every path under it together); arranged by title or newest added, each
          first letter or month is a section. In sections of 5 or more
          books, two or three books lie flat in a small stack, listed as &quot;Books lying
          flat&quot;; a flat book is as thick as its spine, showing its spine photo on its side or its
          title on a label.
        </p>
        <p>
          Under <strong>Decorate the shelf</strong>, pick a <strong>Shelf finish</strong> (including
          dark walnut, light birch and pastel floral boards), a <strong>Backdrop</strong> (light or
          dark), <strong>How much decor</strong> (none, or about one piece per 12, 7 or 4 books) and
          whether to show plaques and flat stacks, then press <strong>Save the look</strong>.{" "}
          <strong>Shuffle the decor</strong> picks a new random arrangement of decor and stacks;{" "}
          <strong>Take all decor off</strong> sets the amount of decor to none. Decor is placed at
          random, but a piece tagged with a theme, genre or vibe goes to the sections whose books
          carry a matching genre or theme (for example a piece tagged spooky goes to horror books and
          one tagged space to science fiction); a piece with no tags, or tagged cozy or cute, suits
          any section. A piece tied to books under <strong>Goes with</strong> on its Edit (a
          category, an author, a series or a single book) stands only beside those books, and not
          at all on a page without them. The same piece never shows on nearby rows: it comes back
          only after about half a page, even when it was uploaded twice under one name. Bookends are the exception: a piece tagged bookend (or with bookend in its
          name) never goes into a gap. It holds up a short run of 3 to 5 books at the start of a
          section of 3 or more books, right against the books. A bookend never stands between two
          books of one series: when a series runs past those first books, the bookends hold up the
          whole series (up to 10 books), or else just the books before it, or that section gets
          no bookends. The run and its bookends stay
          together on one row when they fit; if moving the whole run to the next row would leave a big gap, the run carries on across the rows instead. Either way a left bookend always has books to its right and a right bookend books to its left, never alone at a row&apos;s end. When a left bookend has no right bookend on its row, it and the books after it stand at the far right of the row, so the empty space is beside the bookend; a right bookend with no left one on its row keeps its books at the far left, with the space after it. When a whole bookend set starts its row with just one book after it, that book moves on to the next row and the set stands centered. When wrapping leaves a row at least 48 pixels short of the shelf&apos;s side, a spare decor piece that fits the gap fills it: one tied to that row&apos;s books first, then one themed for them, then a general one, never stretched, never a bookend, never inside a run held up by bookends and never near another copy of itself. If nothing fits, the gap stays. Decor never goes between two books of the same series. A piece with left or right in its name or tags (&quot;Hand bookend
          left&quot; and &quot;Hand bookend right&quot;, or the tags bookend-left and bookend-right)
          stands at that end, and a left and right piece with the same name pair up around one
          run. A bookend with no side stands alone at one end. Each set of bookends holds up one
          section per shelf page, a set whose theme tags fit a section&apos;s books goes there first,
          and the amount none takes bookends off too. All of this is saved once for the whole site, so it is the same on every
          device.
        </p>
        <p>
          <Link href="/bookshelf/decor" className="text-link underline">/bookshelf/decor</Link> is the
          decor collection: the 12 built-in drawings and the owner&apos;s own pictures. Filter it by
          tag, by own pictures or built-in drawings, and sort it by name or newest added. Each piece
          can be put on or taken off the shelf; the owner&apos;s own pieces can also be renamed,
          retagged or deleted under <strong>Edit</strong>. To add pictures, pick up to 20 PNG, JPEG or
          WebP files of 5 MB or less each (10 MB in all per upload) under <strong>Add your own decor</strong> and press{" "}
          <strong>Add to my decor</strong>. A file named &quot;Lotus candle [cozy, botanical].png&quot;
          comes in named Lotus candle with the tags cozy and botanical; tags typed in the form go on
          every picture in that upload. PNGs with a see-through background look best.
        </p>
      </section>

      <section className={sectionClass} aria-labelledby="reading-tracker">
        <h2 id="reading-tracker" className={h2Class}>
          Track a book read but not owned (reading tracker)
        </h2>
        <p>
          The catalog only holds books the owner owns: every catalog book has at least one copy. For a
          book the owner read, is reading, wants to read or stopped reading without owning it (a
          library or borrowed book, for example), use the{" "}
          <Link href="/reading" className="text-link underline">reading tracker</Link>, not
          /books/new. To add one, go to{" "}
          <Link href="/reading/new" className="text-link underline">/reading/new</Link>, fill in the
          fields below and press <strong>Save</strong>. Nothing in the reading tracker adds, changes or
          removes a catalog book or copy, and it never shows on the public shelf.
        </p>
        <p>
          Saving a new entry links it to its catalog book when the catalog surely has that book (the
          same title and an author that agrees, both given), and the saved message says so. Renaming an
          unlinked entry checks again. Each entry has its own page (open it from <code>/reading</code>)
          with the same form to update it. If the owner owns the book and it isn&apos;t linked, that page
          lists matching catalog books with a <strong>Link</strong> button; <strong>Unlink from the catalog book</strong> removes the link.
          An entry&apos;s status and rating are its own and don&apos;t change the catalog book&apos;s.
          The <code>/reading</code> page can show one status at a time:{" "}
          {READING_STATUS_OPTIONS.map((opt) => `${opt.label} (?status=${opt.value.toLowerCase()})`).join(", ")}.
          It also has a <strong>Needs rating</strong> view (<code>?status=needs_rating</code>): only
          books marked Read that have no rating yet, newest finished first. Rating one takes it off
          that list.
        </p>
        <p>
          An entry&apos;s page, and each Currently Reading book on <code>/reading</code> and the home
          page, has three quick buttons: <strong>Update progress</strong> (jumps to the progress
          form), <strong>Add a quote</strong> (opens the quote form) and <strong>Finished</strong>.
          Finished marks the book Read with today&apos;s date as Finished on, in one press, without
          the details form; the rating stays as it was, so an unrated book then shows under Needs
          rating. Finished isn&apos;t shown on a book that is already Read.
        </p>
        <FieldList
          fields={[
            { name: "title", label: "Title", hint: READING_FIELD_HINTS.title },
            { name: "author", label: "Author", hint: READING_FIELD_HINTS.author },
            { name: "status", label: "Status", hint: READING_FIELD_HINTS.status },
            { name: "rating", label: "Rating", hint: READING_FIELD_HINTS.rating },
            { name: "source", label: "Source", hint: READING_FIELD_HINTS.source },
            { name: "finishedOn", label: "Finished on", hint: READING_FIELD_HINTS.finishedOn },
            { name: "notes", label: "Notes", hint: READING_FIELD_HINTS.notes },
          ]}
        />
        <p>
          Status is a dropdown with these choices:{" "}
          {READING_STATUS_OPTIONS.map((opt) => `${opt.label} (${opt.value})`).join(", ")}. Rating is a
          dropdown from half a star to 5 stars in half-star steps (0.5, 1, 1.5 ... 5), or Unrated. A
          To Read book has no rating: the form hides the Rating field while To Read is chosen, and a
          rating sent with To Read is not saved. Source is a dropdown with these choices:{" "}
          {READING_SOURCE_OPTIONS.map((opt) => `${opt.label} (${opt.value})`).join(", ")}. Finished on
          is a date field (YYYY-MM-DD).
        </p>
      </section>

      <section className={sectionClass} aria-labelledby="reading-progress">
        <h2 id="reading-progress" className={h2Class}>
          Track how far you are in a book (progress)
        </h2>
        <p>
          Open the book&apos;s page from <code>/reading</code>. Under <strong>Progress</strong>, pick the
          format, pick what to count by, fill in how far you are, and press{" "}
          <strong>Save progress</strong>. Each format keeps its own progress, so a book read partly in
          print and partly as an audiobook keeps both. Saving a format replaces only that format&apos;s
          progress. <strong>Clear</strong> under a format removes it. The book&apos;s card on{" "}
          <code>/reading</code> shows the format updated last, except for Read books. Progress never
          changes the book&apos;s status or anything in the catalog.
        </p>
        <FieldList
          fields={[
            { name: "format", label: "Format", hint: PROGRESS_FIELD_HINTS.format },
            { name: "unit", label: "Count by", hint: PROGRESS_FIELD_HINTS.unit },
            { name: "position", label: "Page, Percent or Time listened", hint: PROGRESS_FIELD_HINTS.position },
            { name: "total", label: "Page count or Length", hint: PROGRESS_FIELD_HINTS.total },
          ]}
        />
        <p>
          Format is a dropdown: {PROGRESS_FORMAT_OPTIONS.map((opt) => `${opt.label} (${opt.value})`).join(", ")}.
          Count by is a set of radio buttons, and each format takes these:{" "}
          {PROGRESS_FORMAT_OPTIONS.map(
            (opt) =>
              `${PROGRESS_FORMAT_LABELS[opt.value]}: ${PROGRESS_UNITS_BY_FORMAT[opt.value]
                .map((u) => PROGRESS_UNIT_LABELS[u].toLowerCase())
                .join(" or ")}`,
          ).join("; ")}
          . Pages are whole numbers. Percent is a number from 0 to 100 and has no total. Time is typed
          as 5:30, 5h 30m, 45m, or a bare number of hours (5.5 is 5h 30m), and is kept to the minute.
          The page or time can&apos;t be past the total.
        </p>
      </section>

      <section className={sectionClass} aria-labelledby="reading-quotes">
        <h2 id="reading-quotes" className={h2Class}>
          Save a favorite quote from a book (quotes)
        </h2>
        <p>
          Open the book&apos;s page from <code>/reading</code> and open <strong>Add a quote</strong> under{" "}
          <strong>Quotes</strong>. Type or paste the quote, or, when photo reading is turned on, pick or take
          a photo of the page and press <strong>Read the page</strong>: the page&apos;s text (or only the
          lines marked with a highlighter, underline or finger) fills the Quote box, and a printed page
          number fills Where it is. Nothing is saved until <strong>Save quote</strong> is pressed, so check
          and trim the text first. The photo is read once and never stored.
        </p>
        <FieldList
          fields={[
            { name: "text", label: "Quote", hint: "Required, up to 5,000 characters. Line breaks are kept." },
            { name: "location", label: "Where it is", hint: "Optional, up to 100 characters, such as p. 112 or Chapter 4." },
            { name: "note", label: "Your note", hint: "Optional, up to 1,000 characters." },
          ]}
        />
        <p>
          All saved quotes are listed, newest first and searchable, at{" "}
          <Link href="/reading/quotes" className="text-link underline">/reading/quotes</Link>. Each
          quote&apos;s own page (<code>/reading/quotes/&lt;id&gt;</code>) draws a quote card picture in a
          choice of colors and shapes, with <strong>Download picture</strong> and, on phones,{" "}
          <strong>Share</strong>, and has the Edit form and <strong>Delete this quote</strong>. Deleting a
          book from the reading tracker deletes its quotes too. Quotes never change the catalog.
        </p>
      </section>

      <section className={sectionClass} aria-labelledby="reading-timer">
        <h2 id="reading-timer" className={h2Class}>
          Time a reading session, and see your reading days
        </h2>
        <p>
          Open the book&apos;s page from <code>/reading</code>. Under <strong>Reading timer</strong>, pick
          the format and press <strong>Start the timer</strong>. Only one timer runs at a time, across
          every book, and it keeps running if the page is closed. To stop it, come back to the same
          book&apos;s page and press <strong>Stop and save</strong>. <strong>Time read</strong> is
          optional: leave it blank to save the time the timer ran, or type how long you read (such as
          45m or 1:15) if you stopped a while ago. A timer that ran more than 16 hours needs a time
          typed in. The page, percent or time listened under it is optional too; when filled in, it
          updates that format&apos;s progress, as <strong>Save progress</strong> does.{" "}
          <strong>Discard this timer</strong> stops it without saving any time.
        </p>
        <p>
          To add time read without the timer, open <strong>Read without the timer? Add the time</strong>{" "}
          on the book&apos;s page, pick the format and day, type the time read, and press{" "}
          <strong>Add the time</strong>. Each session is listed on the book&apos;s page with{" "}
          <strong>Remove</strong>. Sessions never change the book&apos;s status or anything in the
          catalog.
        </p>
        <p>
          <code>/reading/days</code> shows every day with reading: timed and added sessions plus
          Audiobookshelf listening. It shows days and time read this week and this month, how many days
          and weeks in a row you&apos;ve read lately, a calendar of the last 12 weeks, your longest runs,
          and recent sessions. Today not read yet never ends a run. Days, Audiobookshelf listening
          included, follow the time zone of the browser the timer was last started in. Time timed on a
          book while Audiobookshelf was also logging that book counts once.
        </p>
      </section>

      <section className={sectionClass} aria-labelledby="reading-import">
        <h2 id="reading-import" className={h2Class}>
          Add many books to the reading tracker at once (import)
        </h2>
        <p>
          Go to{" "}
          <Link href="/reading/import" className="text-link underline">/reading/import</Link>. Choose a
          CSV or JSON file, or paste the rows into the box, then press <strong>Preview</strong>. The
          preview runs every check and saves nothing. When it looks right, press{" "}
          <strong>Import</strong>. Both show a report of what was (or would be) added, what was
          skipped and why, and any rows with a problem. Up to {IMPORT_MAX_ROWS} books and about 1 MB
          of text at a time.
        </p>
        <p>
          CSV needs a first row naming the columns; JSON is a list of objects with the same names.
          Only <code>title</code> is required. The columns are <code>title</code>,{" "}
          <code>author</code>, <code>status</code>, <code>rating</code>, <code>source</code>,{" "}
          <code>finishedOn</code> and <code>notes</code>; other columns are ignored and listed in the
          report. Status takes the choices above or words like Finished, Want to Read, Currently
          Reading or DNF, and an empty status means To Read. Rating takes 0.5 to 5 in half-star steps
          (0 or empty means Unrated). Source takes the choices above; empty means Not set. Finished
          on takes YYYY-MM-DD or M/D/YYYY.
        </p>
        <ul className={listClass}>
          <li>
            A book already in the reading tracker is skipped. The same title by the same author
            counts, including a title with or without its series in brackets, and so does an entry
            already linked to that book in the catalog.
          </li>
          <li>
            A book that&apos;s in the catalog but not yet in the reading tracker is added and linked
            to its catalog book. Being in the catalog is no reason to skip it.
          </li>
          <li>
            A book that only might be in the tracker or the catalog is skipped and listed as
            unclear, never guessed: a similar title by the same author, the same title with an
            author missing, or a graphic novel or manga of a book that&apos;s there.
          </li>
          <li>The same title by a different author is a different book and is added.</li>
          <li>The import never adds catalog books, copies or purchases.</li>
        </ul>
      </section>

      <section className={sectionClass} aria-labelledby="reading-diversity">
        <h2 id="reading-diversity" className={h2Class}>
          Reading diversity details and stats
        </h2>
        <p>
          <Link href="/reading/stats" className="text-link underline">/reading/stats</Link> shows, for
          one year, the books in the reading tracker marked Read and finished that year: where their
          authors are from, author gender, documented authors of color, translated works, where the
          books are set, documented lead-character diversity and format, as counts and percentages.
          Each row links to the books (or authors) behind it. &quot;Author stats: By unique
          author&quot; counts each author once instead of once per book. A day with{" "}
          {BULK_DATE_MIN} or more books finished on it is taken for an import date and left out, with
          a note that lists those books and a link to count them anyway.
        </p>
        <p>
          Everything is documented only, never guessed. A book or author with nothing filled in
          counts as &quot;No details yet&quot;. Author of color is Yes only where it is publicly
          documented or self-identified, never from a name, photo, surname or nationality.
        </p>
        <ul className={listClass}>
          <li>
            Book details are on each entry&apos;s page under <strong>Diversity details</strong>:{" "}
            {Object.entries(DIVERSITY_FIELD_HINTS)
              .filter(([k]) => ["workForm", "setting", "translatedFrom", "lead"].includes(k))
              .map(([, hint]) => hint)
              .join(" ")}
          </li>
          <li>
            Author details (country, gender, author of color, note) are on{" "}
            <Link href="/reading/authors" className="text-link underline">/reading/authors</Link>,
            one page per author, shared by all their books. Co-authors each have their own.
          </li>
          <li>
            Many at once:{" "}
            <Link href="/reading/diversity/import" className="text-link underline">
              /reading/diversity/import
            </Link>
            . CSV with a header row, or a JSON list of objects. Press <strong>Preview</strong>, then{" "}
            <strong>Apply</strong>. Columns: <code>title</code> (required), <code>author</code>,{" "}
            <code>finishedOn</code> (YYYY-MM-DD or M/D/YYYY; replaces the entry&apos;s finished
            date), <code>format</code> (novel, graphic novel, manga, nonfiction, short fiction),{" "}
            <code>setting</code>, <code>translatedFrom</code> (a language, or empty),{" "}
            <code>leadPoc</code>, <code>leadLgbtq</code>, <code>leadDisability</code> (yes or no), or
            one <code>leadDiversity</code> column of words such as &quot;POC, LGBTQ+&quot;,{" "}
            <code>diversityNote</code>, <code>authorCountry</code>, <code>authorGender</code> (woman,
            man, nonbinary, unknown), <code>authorPoc</code> (yes, or no / not documented) and{" "}
            <code>authorNote</code>.
          </li>
          <li>
            A row fills in only a book surely in the tracker (same title and author); one that only
            might be, or isn&apos;t there, is listed and changes nothing. A column left out of the
            file leaves that detail as it is; a column that&apos;s there but empty clears it. Author
            columns are skipped for a co-authored book.
          </li>
        </ul>
      </section>

      <section className={sectionClass} aria-labelledby="shelves">
        <h2 id="shelves" className={h2Class}>
          Seasonal shelves and the Up next short list
        </h2>
        <p>
          Both are lists the owner fills by hand with books already in the app: catalog books, TBR
          books and reading tracker entries. Putting a book on one, or taking it off, never changes the
          book anywhere else.
        </p>
        <ul className={listClass}>
          <li>
            <Link href="/up-next" className="text-link underline">/up-next</Link> is the short list: the
            next few books the owner means to read, in order. It holds up to {SHORT_LIST_LIMIT} books;
            Add is refused once it&apos;s full. A book marked Read or Did Not Finish shows a
            &quot;Finished&quot; sticker as a hint to take it off.
          </li>
          <li>
            <Link href="/seasonal" className="text-link underline">/seasonal</Link> lists the seasonal
            shelves, the current season&apos;s first, with a <strong>Make shelf</strong> form below.
            Each shelf has its own page at /seasonal/&lt;id&gt;, with &quot;Rename or delete this
            shelf&quot; at the bottom.
          </li>
          <li>
            To add a book on either page, type a title or author in the &quot;Add a book&quot; search
            and press <strong>Search</strong>. Matches are grouped by where they are (catalog, TBR,
            reading tracker); press the <strong>Add</strong> button beside one. Each book on a list has
            Move up, Move down and &quot;Take off this list&quot; buttons.
          </li>
        </ul>
        <p className="font-medium text-foreground-strong">Make shelf fields</p>
        <FieldList
          fields={[
            { name: "name", label: "Name", hint: SHELF_FIELD_HINTS.name },
            { name: "season", label: "Season", hint: SHELF_FIELD_HINTS.season },
            { name: "description", label: "Description", hint: SHELF_FIELD_HINTS.description },
          ]}
        />
      </section>

      <section className={sectionClass} aria-labelledby="download-lists">
        <h2 id="download-lists" className={h2Class}>
          Download the whole catalog, TBR or reading tracker
        </h2>
        <p>
          To get a complete copy of a list, don&apos;t scroll or page through it. Open{" "}
          <Link href="/export" className="text-link underline">/export</Link> and use its download
          links. Each one is a CSV file with every row and a header row naming the columns. The files
          sit behind the same login as every other page. Each row&apos;s <code>id</code> stays the same
          from one download to the next, so it can be used to match rows.
        </p>
        <ul className={listClass}>
          {EXPORT_LISTS.map((list) => (
            <li key={list}>
              <code>/export/{list}</code>: {EXPORT_DESCRIPTIONS[list].what} Columns:{" "}
              <code>{EXPORT_DESCRIPTIONS[list].columns.join(", ")}</code>.
            </li>
          ))}
        </ul>
        <p>
          Statuses use the site&apos;s own words (for example &quot;To Read&quot; or &quot;Did Not
          Finish&quot;). Ratings are numbers from 0.5 to 5, dates are YYYY-MM-DD, and catalog formats
          are separated by &quot;; &quot;. A cell that starts with =, +, - or @ has an apostrophe added
          in front.
        </p>
      </section>

      <section className={sectionClass} aria-labelledby="bulk-edit">
        <h2 id="bulk-edit" className={h2Class}>
          Change many books, copies or decor pictures at once
        </h2>
        <p>
          Download the Catalog list at <Link href="/export" className="text-link underline">/export</Link>,
          edit its cells in a spreadsheet, save it as CSV and bring it back at{" "}
          <Link href="/export/bulk-edit" className="text-link underline">/export/bulk-edit</Link>.
          Preview lists every change, every refused cell and every problem before anything is saved;
          Apply is offered after a Preview and saves what passed. A file can also hold just{" "}
          <code>id</code> and the columns to change.
        </p>
        <BulkEditRules listClass={listClass} />
        <p>
          Each print copy&apos;s format, edition, publisher, year and ISBN work the same way:
          download the Copies list at <code>/export/copies</code>, edit it, and choose Copies under
          Which list on the bulk edit page.
        </p>
        <CopyBulkEditRules listClass={listClass} />
        <p>
          Decor works the same way: download the Decor list at{" "}
          <code>/export/decor</code>, edit it, and choose
          Decor under Which list on the bulk edit page.
        </p>
        <DecorBulkEditRules listClass={listClass} />
      </section>

      <section className={sectionClass} aria-labelledby="tags">
        <h2 id="tags" className={h2Class}>
          Genres and themes
        </h2>
        <p>
          Catalog books, TBR books and reading tracker entries each have one genre (for example
          Fantasy) and any number of themes (for example found family, enemies to lovers). Each list
          keeps its own, so tagging a catalog book doesn&apos;t tag its reading tracker entry.
        </p>
        <ul className={listClass}>
          <li>
            Set them on a book&apos;s edit page, on each row of the{" "}
            <Link href="/tbr" className="text-link underline">TBR page</Link>, on a reading tracker
            entry&apos;s page, or when adding a book (fields name=&quot;genre&quot; and
            name=&quot;themes&quot;). Themes are separated by commas. A genre or theme already used
            anywhere keeps that spelling, so &quot;found family&quot; and &quot;Found Family&quot; are
            one theme.
          </li>
          <li>
            When adding a book, the title lookup or ISBN scan may suggest a genre from the
            book&apos;s subjects. It is only a suggestion and can be changed or cleared.
          </li>
          <li>
            The Audiobookshelf sync gives a catalog book with no genre and no themes its
            Audiobookshelf genres: the first as the genre, the rest as themes. It never changes a
            book whose tags were set by hand or by the import.
          </li>
          <li>
            Filter by genre or theme with the menus on the home page search,{" "}
            <Link href="/books" className="text-link underline">All Books</Link>, the TBR page and the{" "}
            <Link href="/reading" className="text-link underline">reading tracker</Link> (URL
            parameters genre= and theme=; the value {NO_TAG} finds books with none yet). All Books and
            the reading tracker can sort by genre (sort=genre), and the TBR page can group by genre
            (group=genre).
          </li>
          <li>
            To tag many books at once, download a list from{" "}
            <Link href="/export" className="text-link underline">/export</Link>, fill in its genre and
            themes columns, and bring it back at{" "}
            <Link href="/tags/import" className="text-link underline">/tags/import</Link>. Rows match
            by id. A blank cell changes nothing, and &quot;Only fill blanks&quot; (on by default) leaves
            tags a book already has. Press Preview before Apply.
          </li>
        </ul>
      </section>

      <section className={sectionClass} aria-labelledby="categories">
        <h2 id="categories" className={h2Class}>
          Categories
        </h2>
        <p>
          Every catalog book can have one of your own broad categories (Fantasy, Sci-fi, Romance,
          Mystery, Horror, Translated Fiction, Literary Fiction, Historical Fiction, Manga, Light
          Novels, Young Adult, Children&apos;s, Graphic Novels, Comics, Classics, Business, Philosophy,
          Non Fiction, Memoir, Art, Cooking, Coloring Books, Social Science, Humor, Poetry, Religion &amp;
          Spirituality), on top of its genre and themes.
        </p>
        <ul className={listClass}>
          <li>
            A book takes the category its genre and themes point to. On the{" "}
            <Link href="/categories" className="text-link underline">Categories page</Link> each genre
            and theme shows the category its words suggest; pick another (or no category) and every
            book with it moves.
          </li>
          <li>
            When a book fits two: formats (Coloring Books, Manga, Light Novels, Comics, Graphic Novels)
            win, then Children&apos;s and Young Adult, then Classics, then Fantasy, Sci-fi, Romance,
            Mystery, Horror and Historical Fiction, then Memoir, then Translated Fiction, then the rest. The
            Categories page lists the details.
          </li>
          <li>
            The books of one series stay together: they all go to the category most of them get (a
            tie goes to the one earlier in your list). A book set by hand stays where you put it, and a
            manga or light novel edition keeps its own category.
          </li>
          <li>
            Young Adult can be switched on or off on the Categories page. On, a YA book is Young Adult
            with its own category inside (Young Adult · Fantasy), and the bookshelf gives each its own
            plaque. Off, YA books go to their own categories.
          </li>
          <li>
            Set one book by hand with the Category box on its edit page. A book set by hand keeps its
            category whatever its genre says, until you pick &quot;From its genre and themes&quot; again.
          </li>
          <li>
            The <Link href="/bookshelf?show=all&format=any&sort=category" className="text-link underline">bookshelf</Link>{" "}
            can stand in categories (sort=category), with a plaque for each, and{" "}
            <Link href="/books" className="text-link underline">All Books</Link> can filter by one
            (category=, or {NO_CATEGORY} for books with none yet).
          </li>
          <li>
            To set many books at once, download the catalog from{" "}
            <Link href="/export" className="text-link underline">/export</Link>, fill in its category
            column (a category, auto or none), and bring it back on the Categories page. Rows match by
            id. Press Preview before Apply.
          </li>
        </ul>
      </section>

      <section className={sectionClass} aria-labelledby="shelf-tags">
        <h2 id="shelf-tags" className={h2Class}>
          Tags (whose book it is)
        </h2>
        <p>
          Catalog books and TBR books can carry any number of tags of your own, set by hand. The first
          use is whose book it is: for example Mine, Jonathan&apos;s or Shared. Tags are separate from
          genres and themes, and no sync or import changes them.
        </p>
        <ul className={listClass}>
          <li>
            Set them on a book&apos;s edit page (field name=&quot;shelfTags&quot;) or in the Tags box on
            each row of the <Link href="/tbr" className="text-link underline">TBR page</Link>, separated
            by commas. A tag already in use keeps that spelling, and capital letters and apostrophes
            don&apos;t count, so &quot;jonathans&quot; is saved as &quot;Jonathan&apos;s&quot; once that
            tag exists.
          </li>
          <li>
            Filter with the two tag menus on the home page search,{" "}
            <Link href="/books" className="text-link underline">All Books</Link> and the TBR page: one
            shows only books with a tag (URL parameter tag=; the value {NO_TAG} finds books with no tags
            yet), the other leaves out books with a tag (notTag=), for example everything except
            Jonathan&apos;s.
          </li>
          <li>
            To tag many books at once, narrow All Books or the TBR page to them (for example search
            &quot;Star Wars&quot;), then use &quot;Tag these books&quot; (
            <Link href="/books/tag" className="text-link underline">/books/tag</Link> or{" "}
            <Link href="/tbr/tag" className="text-link underline">/tbr/tag</Link>, with the same URL
            parameters as the list). Every book is ticked; untick any to leave alone, then add or take
            off one tag. Up to 500 books at a time.
          </li>
          <li>
            The catalog and TBR downloads at <Link href="/export" className="text-link underline">/export</Link>{" "}
            have a tags column, separated by &quot;; &quot;.
          </li>
        </ul>
      </section>

      <section className={sectionClass} aria-labelledby="after-saving">
        <h2 id="after-saving" className={h2Class}>
          How to tell a save worked
        </h2>
        <p>
          After a save, the page shows a short confirmation near the top. These are the messages you
          may see:
        </p>
        <ul className={listClass}>
          {Object.values(SAVED_MESSAGES).map((message) => (
            <li key={message}>&quot;{message}&quot;</li>
          ))}
        </ul>
        <p>
          If a save fails, the form stays on screen with an error message under the fields, such as
          &quot;Title is required&quot; or &quot;A valid format is required&quot;. Fix that field and
          press Save again.
        </p>
      </section>

      <section className={sectionClass} aria-labelledby="leave-alone">
        <h2 id="leave-alone" className={h2Class}>
          Leave these to the owner unless they ask
        </h2>
        <ul className={listClass}>
          <li>
            Delete buttons, including &quot;Delete this preorder&quot;, &quot;Delete from the
            reading tracker&quot;, &quot;Delete this shelf&quot; and the TBR page&apos;s &quot;Remove&quot; buttons. Deleting a book&apos;s last
            copy removes the book.
          </li>
          <li>Ordering or paying for a book. The site only records a preorder after the owner orders it.</li>
          <li>
            Merging duplicate books on the duplicates page, and the &quot;Remove extra copies&quot;
            button on its Repeated copies page, which deletes identical &quot;Other&quot; copies.
          </li>
          <li>
            Refresh, sync, recompute and price tracking buttons. These pull in data from
            Audiobookshelf and stores.
          </li>
          <li>
            Ebooks and audiobooks. They come in from Audiobookshelf on their own and aren&apos;t added
            by hand.
          </li>
        </ul>
      </section>
    </main>
  );
}

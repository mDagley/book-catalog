// A plain-language confirmation shown after a form saves.
//
// Every save in the app ends in a redirect, and before this the page you
// landed on looked exactly like it did before you pressed Save -- nothing on
// it said the save had worked. That is easy to shrug off for a person, but an
// AI agent driving the site (see /help) reads the page as text and has no
// other way to tell "saved" from "nothing happened". So each save action now
// redirects with a `?saved=<code>` query param, and the destination page
// renders this notice as a role="status" message, which screen readers and
// agents both pick up.
//
// Only the fixed codes below produce a message; anything else in the param
// (a typo, a hand-edited URL) renders nothing rather than echoing
// user-controlled text into the page.
export const SAVED_MESSAGES = {
  added: "Saved. A copy of this book is now in your catalog.",
  "copy-added": "Saved. The new copy was added to this book.",
  "copy-deleted": "Deleted. That copy was removed from this book.",
  "book-deleted": "Deleted. That was the book's last copy, so the book was removed from your catalog.",
  book: "Saved. The book's title, author and ISBN were updated.",
  series: "Saved. The series details were updated.",
  copy: "Saved. The copy's details were updated.",
  cover: "Saved. The cover was updated.",
  "cover-removed": "Removed. That copy has no cover now.",
  "copy-cover-removed": "Saved. The copy's details were updated and its cover was removed.",
  "spine-retry": "Nothing was saved. The book changed while saving, so try the spine photo again.",
  "spine-server-error": "Nothing was saved. The server can't read photos right now, so the spine photo wasn't added.",
  "spine-not-removed": "Nothing was removed. This book had no spine photo by then.",
  spine: "Saved. The spine photo was updated. The front cover didn't change.",
  "spine-removed": "Removed. The bookshelf shows a spine colored from the cover again.",
  "spine-not-saved": "Nothing was saved. Choose one PNG, JPEG or WebP photo of the spine, 8 MB or smaller.",
  "tbr-added": "Saved. The book was added to your TBR as a book to buy.",
  "tbr-removed": "Removed. The book was taken off your TBR.",
  "tbr-not-removed": "Nothing was removed. That book was already gone from your TBR.",
  "copies-collapsed": "Removed. Each of those books now has one copy instead of several identical ones.",
  "copies-not-collapsed": "Nothing was removed. No book had identical extra copies left.",
  "read-status": "Saved. The read status was updated.",
  rating: "Saved. The rating was updated.",
  "read-status-synced": "Saved. Audiobookshelf will manage the read status again.",
  "read-date": "Saved. The read date was updated.",
  "read-date-invalid": "Nothing was saved. The read date wasn't a real date.",
  "genre-language": "Saved. The genre, themes and language were updated.",
  "tbr-tags": "Saved. The genre and themes were updated.",
  "tbr-tags-not-saved":
    "Nothing was saved. Genre must be 100 characters or fewer, and themes 20 or fewer of up to 50 characters each, or the book is no longer on your TBR.",
  "genre-invalid":
    "Nothing was saved. Genre and language must be 100 characters or fewer, and themes 20 or fewer of up to 50 characters each.",
  "shelf-tags": "Saved. The book's tags were updated.",
  category: "Saved. The book's category was updated.",
  "category-rule": "Saved. Every book's category was worked out again.",
  "young-adult": "Saved. Every book's category was worked out again for the Young Adult switch.",
  "category-invalid": "Nothing was saved. Pick one of the categories in the list.",
  "shelf-tags-invalid": "Nothing was saved. Use 20 tags or fewer, each 50 characters or fewer.",
  "tbr-shelf-tags": "Saved. The tags were updated.",
  "tbr-shelf-tags-not-saved":
    "Nothing was saved. Use 20 tags or fewer, each 50 characters or fewer, or the book is no longer on your TBR.",
  "bulk-tags-added": "Saved. The tag was added to the books you ticked.",
  "bulk-tags-removed": "Saved. The tag was taken off the books you ticked.",
  "bulk-tags-unchanged":
    "Nothing was changed. The books you ticked already had that tag, or didn't have it to take off.",
  "bulk-tags-some-at-limit":
    "Saved for some of the books you ticked. The others already have 20 tags, the most a book can have, so the tag wasn't added to them.",
  "bulk-tags-at-limit":
    "Nothing was changed. The books you ticked that didn't have the tag already have 20 tags, the most a book can have.",
  "bulk-tags-invalid":
    "Nothing was saved. Tick at least one book and type or pick one tag of up to 50 characters, with no commas.",
  "tbr-priority": "Saved. The TBR priority was updated.",
  "tbr-priority-not-saved": "Nothing was saved. That book is no longer on your TBR.",
  "tbr-release-date": "Saved. The release date was updated.",
  "tbr-release-date-not-saved":
    "Nothing was saved. Check the date, or the book may no longer be on your TBR.",
  "scan-added": "Saved. A copy of that book is now in your catalog. Scan the next one.",
  "candidate-added": "Saved. The book is flagged as a preorder candidate.",
  "candidate-removed": "Removed. The book is no longer a preorder candidate.",
  "candidate-not-removed":
    "Nothing was removed. That book is no longer a candidate, for example because it was already ordered.",
  "candidate-not-added":
    "Nothing was flagged. That book was already gone, or its release date isn't in the future.",
  "preorder-added": "Saved. The preorder was added.",
  preorder: "Saved. The preorder was updated.",
  "preorder-received":
    "Saved. The preorder was marked received, and a copy of the book is now in your catalog.",
  "preorder-deleted": "Deleted. The preorder was removed.",
  "preorder-not-found": "Nothing was deleted. That preorder was already gone.",
  "reading-added": "Saved. The book was added to your reading tracker. Your catalog was not changed.",
  "reading-added-linked":
    "Saved. The book was added to your reading tracker and linked to the same book in your catalog. Your catalog was not changed.",
  reading: "Saved. The reading tracker entry was updated.",
  "reading-diversity": "Saved. This book's diversity details were updated.",
  "reading-progress": "Saved. Your progress was updated.",
  "reading-finished": "Saved. The book is marked Read, finished today.",
  "reading-already-read": "Nothing was changed. This book was already marked Read.",
  "reading-not-found-finish": "Nothing was changed. That book is no longer in your reading tracker.",
  "reading-progress-cleared": "Cleared. That format's progress was removed.",
  "reading-progress-none": "Nothing was changed. That format had no progress saved.",
  "timer-started": "Started. The reading timer is running for this book.",
  "timer-already-running":
    "Nothing was started. The reading timer is already running, so stop it before timing another session.",
  "timer-not-started": "Nothing was started. Check the format, or the book may no longer be in your reading tracker.",
  "timer-stopped": "Saved. The timer stopped and the session was added to your reading days.",
  "timer-stopped-progress":
    "Saved. The timer stopped, the session was added to your reading days, and your progress was updated.",
  "timer-stopped-progress-not-saved":
    "Saved. The timer stopped and the session was added to your reading days, but your progress wasn't updated.",
  "timer-discarded": "Discarded. The timer stopped and no time was saved.",
  "timer-not-running": "Nothing was changed. The timer wasn't running.",
  "session-added": "Saved. The session was added to your reading days.",
  "session-removed": "Removed. That session is no longer in your reading days.",
  "quote-added": "Saved. The quote was added to this book.",
  "quote-saved": "Saved. The quote was updated.",
  "quote-deleted": "Deleted. That quote was removed from this book.",
  "quote-not-found": "Nothing was changed. That quote was already gone.",
  "session-not-found": "Nothing was removed. That session was already gone.",
  "author-details": "Saved. The author's details were updated.",
  "reading-saved-linked":
    "Saved. The reading tracker entry was updated and is now linked to the same book in your catalog. Your catalog was not changed.",
  "reading-deleted": "Deleted. The book was removed from your reading tracker. Your catalog was not changed.",
  "reading-not-found": "Nothing was deleted. That book was already gone from your reading tracker.",
  "reading-linked": "Saved. The reading tracker entry is now linked to the book in your catalog.",
  "reading-unlinked":
    "Saved. The reading tracker entry is no longer linked to a catalog book. The catalog book was not changed.",
  "reading-not-linked": "Nothing was changed. That book or reading tracker entry was already gone.",
  "bookshelf-decor": "Saved. The bookshelf's look was updated.",
  "bookshelf-shuffled": "Saved. The decor and stacks were shuffled into a new arrangement.",
  "bookshelf-cleared": "Saved. All the decor was taken off the shelf. Shuffle the decor brings it back.",
  "bookshelf-default": "Saved. The bookshelf will open on this view from now on, on your phone and computer.",
  "bookshelf-default-cleared":
    "Saved. The bookshelf will open on All books, any format, arranged by author again.",
  // The bookshelf's decor collection (/bookshelf/decor).
  "decor-added": "Saved. The new decor is in your collection and on the shelf.",
  "decor-replaced": "Saved. The new pictures replaced the old ones of the pieces with the same names.",
  "decor-none": "Nothing was added. Pick one or more PNG, JPEG or WebP pictures of 5 MB or less each, 10 MB in all per upload.",
  "decor-saved": "Saved. The decor piece was updated.",
  "decor-deleted": "Deleted. The decor piece and its picture were removed.",
  "decor-gone": "Nothing was changed. That decor piece was already gone.",
  "decor-all-on": "Saved. Every decor piece is on the shelf.",
  "decor-all-off": "Saved. Every decor piece was taken off the shelf.",
  // Seasonal shelves and the short list (issue #113).
  "shelf-created": "Saved. The new shelf is ready. Use the search on its page to add books.",
  "shelf-updated": "Saved. The shelf's name, season and description were updated.",
  "shelf-invalid":
    "Nothing was saved. A shelf needs a name of 80 characters or fewer, and a description of 500 or fewer.",
  "shelf-deleted":
    "Deleted. The shelf was removed. Its books are still in your catalog, TBR and reading tracker.",
  "shelf-not-found": "Nothing was changed. That shelf was already gone.",
  "shelf-book-added":
    "Added. The book is on this list. Your catalog, TBR and reading tracker were not changed.",
  "shelf-book-removed":
    "Removed. The book was taken off this list. It is still in your catalog, TBR or reading tracker.",
  "shelf-book-moved": "Saved. The order of this list was updated.",
  "shelf-book-gone": "Nothing was changed. That book was already off this list.",
  "shelf-book-duplicate": "Nothing was added. That book is already on this list.",
  "shelf-book-not-found": "Nothing was added. That book is no longer in the app.",
  "short-list-full":
    "Nothing was added. Your short list already holds 10 books. Take one off to make room.",
} as const;

export type SavedCode = keyof typeof SAVED_MESSAGES;

export function savedMessage(code: string | string[] | undefined): string | null {
  const value = Array.isArray(code) ? code[0] : code;
  if (!value || !Object.hasOwn(SAVED_MESSAGES, value)) return null;
  return SAVED_MESSAGES[value as SavedCode];
}

export function SavedNotice({ code }: { code: string | string[] | undefined }) {
  const message = savedMessage(code);
  if (!message) return null;
  return (
    <p
      role="status"
      className="mb-4 rounded-2xl border-2 border-dashed border-accent-strong bg-surface-tint px-4 py-2 text-sm text-foreground-strong"
    >
      {message}
    </p>
  );
}

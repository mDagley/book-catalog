"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import type { CoverBackfillState } from "@/lib/actions/coverBackfill";
import type { BackfillBook, BackfillList, BackfillStatus, CoverProposal, FindReport, SaveReport } from "@/lib/coverBackfill";
import { describeEdition } from "@/lib/coverSearch";
import { Button } from "@/components/ui/Button";
import { RowList } from "@/components/ReadingImportForm";
import { TicketCard } from "@/components/ui/TicketCard";

const fieldClass =
  "mt-1 w-full rounded-2xl border-2 border-perforation bg-surface px-3 py-2 text-foreground focus:border-accent-strong focus:outline-none focus:ring-2 focus:ring-link";

const LIST_LABELS: Record<BackfillList, string> = { catalog: "Catalog", tbr: "To-buy list" };

function BookLink({ book }: { book: BackfillBook }) {
  return (
    <>
      <Link href={book.href} className="text-link underline">
        {book.title}
      </Link>
      {book.author && <span className="text-foreground-muted"> by {book.author}</span>}
    </>
  );
}

export function StatusView({ list, status }: { list: BackfillList; status: BackfillStatus }) {
  return (
    <section aria-live="polite" className="mt-6 space-y-3">
      <h2 className="section-title text-xl text-foreground-strong">{LIST_LABELS[list]}: where things stand</h2>
      <p className="text-sm text-foreground-muted">
        {status.total.toLocaleString()} with no cover (or, in the catalog, no print cover) that only a
        title search, an ISBN or a cover picked by hand can fix. {status.notSearched.toLocaleString()} not looked at yet,{" "}
        {status.noMatch.toLocaleString()} where nothing was found, {status.skipped.toLocaleString()}{" "}
        where you didn&apos;t take the cover found.
      </p>
      <RowList title="Nothing found: add an ISBN or pick a cover by hand" count={status.noMatch}>
        {status.noMatchExamples.map((book) => (
          <li key={book.targetId}>
            <BookLink book={book} />
          </li>
        ))}
        {status.noMatch > status.noMatchExamples.length && (
          <li className="text-foreground-muted">
            and {(status.noMatch - status.noMatchExamples.length).toLocaleString()} more
          </li>
        )}
      </RowList>
      <RowList title="Cover found but not taken" count={status.skipped}>
        {status.skippedExamples.map((book) => (
          <li key={book.targetId}>
            <BookLink book={book} />
          </li>
        ))}
        {status.skipped > status.skippedExamples.length && (
          <li className="text-foreground-muted">
            and {(status.skipped - status.skippedExamples.length).toLocaleString()} more
          </li>
        )}
      </RowList>
    </section>
  );
}

function ProposalRow({
  proposal,
  ticked,
  onToggle,
}: {
  proposal: CoverProposal;
  ticked: boolean;
  onToggle: (value: boolean) => void;
}) {
  const { cover } = proposal;
  const edition = describeEdition(cover.edition);
  const inputId = `cover-${proposal.targetId}`;
  return (
    <TicketCard className="flex gap-3 p-3">
      {/* Shown from Open Library only here, before saving; a saved cover is downloaded into the uploads folder. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={cover.coverUrl}
        alt={`Cover found for ${proposal.title}`}
        className="h-32 w-auto flex-none rounded-lg border-2 border-perforation object-contain"
        loading="lazy"
      />
      <div className="min-w-0 flex-1 space-y-1 text-sm">
        <p className="font-semibold text-foreground-strong">
          <BookLink book={proposal} />
        </p>
        <p>
          Found: {cover.matchedTitle}
          {cover.matchedAuthor ? ` by ${cover.matchedAuthor}` : ""}
          {cover.firstPublishYear ? ` (first published ${cover.firstPublishYear})` : ""}
        </p>
        <p className="text-foreground-muted">
          {edition ? `Edition: ${edition}` : "Open Library doesn't say which edition this cover is from."}
        </p>
        {cover.confidence === "low" && (
          <p className="text-foreground-muted">Not a sure match, so it starts unticked.</p>
        )}
        {cover.workId && (
          <a
            href={`https://openlibrary.org/works/${cover.workId}`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-link underline"
          >
            See it on Open Library
          </a>
        )}
        <label htmlFor={inputId} className="flex items-center gap-2 pt-1 text-foreground">
          <input
            id={inputId}
            type="checkbox"
            checked={ticked}
            onChange={(event) => onToggle(event.target.checked)}
            className="accent-accent"
          />
          Use this cover
        </label>
      </div>
    </TicketCard>
  );
}

function FindView({
  found,
  formAction,
  isPending,
}: {
  found: FindReport;
  formAction: (formData: FormData) => void;
  isPending: boolean;
}) {
  // Sure matches start ticked; everything else waits for a tick.
  const [ticked, setTicked] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(found.proposals.map((p) => [p.targetId, p.cover.confidence === "high"])),
  );
  const decisions = JSON.stringify(
    found.proposals.map((p) => ({ targetId: p.targetId, coverUrl: p.cover.coverUrl, save: ticked[p.targetId] === true })),
  );
  const count = Object.values(ticked).filter(Boolean).length;
  return (
    <section aria-live="polite" className="mt-6 space-y-3">
      <h2 className="section-title text-xl text-foreground-strong">
        Found {found.proposals.length} {found.proposals.length === 1 ? "cover" : "covers"} to check
      </h2>
      <p className="text-sm text-foreground-muted">
        Nothing is saved yet. Tick the covers that are right and press Save. Unticked ones aren&apos;t
        offered again unless you tick Search again. {found.noMatch.length} found nothing
        {found.failed.length > 0 && `, and ${found.failed.length} couldn't be looked up just now (they're tried again next time)`}.
      </p>
      {found.proposals.length > 0 && (
        <>
          <ul className="space-y-3">
            {found.proposals.map((proposal) => (
              <ProposalRow
                key={proposal.targetId}
                proposal={proposal}
                ticked={ticked[proposal.targetId] === true}
                onToggle={(value) => setTicked((prev) => ({ ...prev, [proposal.targetId]: value }))}
              />
            ))}
          </ul>
          <form action={formAction}>
            <input type="hidden" name="list" value={found.list} />
            <input type="hidden" name="mode" value="save" />
            <input type="hidden" name="decisions" value={decisions} />
            <Button type="submit" disabled={isPending}>
              {isPending ? "Saving..." : `Save ${count} ticked ${count === 1 ? "cover" : "covers"}`}
            </Button>
          </form>
        </>
      )}
      <RowList title="Nothing found" count={found.noMatch.length}>
        {found.noMatch.map((book) => (
          <li key={book.targetId}>
            <BookLink book={book} />
          </li>
        ))}
      </RowList>
      <RowList title="Couldn't be looked up just now" count={found.failed.length}>
        {found.failed.map((book) => (
          <li key={book.targetId}>
            <BookLink book={book} />
          </li>
        ))}
      </RowList>
    </section>
  );
}

function SaveView({ saved }: { saved: SaveReport }) {
  const n = saved.saved.length;
  return (
    <section aria-live="polite" className="mt-6 space-y-3">
      <h2 className="section-title text-xl text-foreground-strong">
        Saved {n} {n === 1 ? "cover" : "covers"}
      </h2>
      <p className="text-sm text-foreground-muted">
        {saved.skipped} left unticked
        {saved.alreadyCovered.length > 0 && `, ${saved.alreadyCovered.length} already had a cover by then`}
        {saved.failed.length > 0 && `, ${saved.failed.length} couldn't be downloaded (offered again next time)`}
        {saved.gone > 0 && `, ${saved.gone} no longer on this list`}.
      </p>
      <RowList title="Saved" count={n}>
        {saved.saved.map((book) => (
          <li key={book.targetId}>
            <BookLink book={book} />
          </li>
        ))}
      </RowList>
      <RowList title="Couldn't be downloaded" count={saved.failed.length} open>
        {saved.failed.map((book) => (
          <li key={book.targetId}>
            <BookLink book={book} />
          </li>
        ))}
      </RowList>
    </section>
  );
}

// Find covers by title and author, tick the right ones, save them.
export function CoverBackfillForm({
  action,
  statuses,
}: {
  action: (state: CoverBackfillState, formData: FormData) => Promise<CoverBackfillState>;
  statuses: Record<BackfillList, BackfillStatus>;
}) {
  const [state, formAction, isPending] = useActionState(action, {});
  const [list, setList] = useState<BackfillList>("catalog");
  const [searchAgain, setSearchAgain] = useState(false);
  const status = state.found?.status ?? state.saved?.status ?? statuses[list];
  const statusList = state.found?.list ?? state.saved?.list ?? list;

  return (
    <>
      <form action={formAction} className="space-y-4">
        <div>
          <label htmlFor="backfill-list" className="block text-sm font-medium text-foreground">
            Which list
          </label>
          <select
            id="backfill-list"
            name="list"
            value={list}
            onChange={(event) => setList(event.target.value as BackfillList)}
            className={fieldClass}
          >
            <option value="catalog">Catalog</option>
            <option value="tbr">To-buy list</option>
          </select>
        </div>
        <label className="flex items-center gap-2 text-sm text-foreground">
          <input
            type="checkbox"
            name="searchAgain"
            value="1"
            checked={searchAgain}
            onChange={(event) => setSearchAgain(event.target.checked)}
            className="accent-accent"
          />
          Search again: also look at books searched before
        </label>
        <input type="hidden" name="mode" value="find" />
        {state.error && (
          <p role="alert" className="text-sm text-danger">
            {state.error}
          </p>
        )}
        <Button type="submit" variant="secondary" disabled={isPending}>
          {isPending ? "Looking..." : "Find covers"}
        </Button>
      </form>
      {state.found && (
        // A new find (or a changed cover or confidence) starts with fresh ticks.
        <FindView key={JSON.stringify(state.found.proposals.map((p) => [p.targetId, p.cover.coverUrl, p.cover.confidence]))} found={state.found} formAction={formAction} isPending={isPending} />
      )}
      {state.saved && <SaveView saved={state.saved} />}
      <StatusView list={statusList} status={status} />
    </>
  );
}

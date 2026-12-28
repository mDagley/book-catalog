import type { SpineImportResult } from "@/lib/spineImages";

// Where the spine photo upload (/api/spines) sends the owner back to: the
// spines page with how many photos were added and the first few skipped,
// each with why.
const SHOWN_SKIPPED = 10;
const MAX_REASON_TEXT = 1500;

export function spinesPageHref(result: SpineImportResult & { tooBig?: boolean }): string {
  const search = new URLSearchParams();
  search.set("added", String(result.added));
  search.set("skipped", String(result.skipped.length));
  if (result.tooBig) search.set("tooBig", "1");
  const reasons = result.skipped
    .slice(0, SHOWN_SKIPPED)
    .map((s) => `${s.name}: ${s.reason}`)
    .join("\n")
    .slice(0, MAX_REASON_TEXT);
  if (reasons) search.set("why", reasons);
  return `/bookshelf/spines?${search.toString()}`;
}

export interface SpinesPageNotice {
  added: number;
  skipped: number;
  tooBig: boolean;
  why: string[];
}

type Param = string | string[] | undefined;

// The first value of a query parameter given more than once.
function first(value: Param): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export function parseSpinesNotice(raw: { added?: Param; skipped?: Param; tooBig?: Param; why?: Param }): SpinesPageNotice | null {
  const params = { added: first(raw.added), skipped: first(raw.skipped), tooBig: first(raw.tooBig), why: first(raw.why) };
  if (params.added === undefined) return null;
  const count = (value: string | undefined) => {
    const n = Number.parseInt(value ?? "", 10);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  };
  return {
    added: count(params.added),
    skipped: count(params.skipped),
    tooBig: params.tooBig === "1",
    why: (params.why ?? "").split("\n").filter(Boolean).slice(0, SHOWN_SKIPPED),
  };
}

// Builds the /tbr URL to land on after a TBR action, keeping the view the
// person was on (search text, the pending-match filter, and the genre and
// theme filters and genre grouping of issue #112) and adding the ?saved=
// confirmation code (see SavedNotice). Kept out of the server-action file
// because "use server" modules may only export async functions.
//
// A row's forms carry the view's genre and theme as viewGenre and viewTheme
// (see TbrViewFields), since a row's own tag form already sends genre and
// themes as the values to save. The hand-set tag filters of issue #116
// travel the same way, as viewTag and viewNotTag.
export interface TbrReturnView {
  q?: string;
  pending?: string;
  viewGenre?: string;
  viewTheme?: string;
  viewGroup?: string;
  viewTag?: string;
  viewNotTag?: string;
  // The page of the list the row was on (issue #178 follow-up), so saving
  // a row returns to it. Sent as "page"; no row form has a field of that
  // name.
  page?: string;
}

export function tbrReturnUrl(input: TbrReturnView & { saved: string }): string {
  const params = new URLSearchParams();
  const q = input.q?.trim();
  if (q) params.set("q", q);
  if (input.pending === "1") params.set("pending", "1");
  const genre = input.viewGenre?.trim();
  if (genre) params.set("genre", genre);
  const theme = input.viewTheme?.trim();
  if (theme) params.set("theme", theme);
  if (input.viewGroup === "genre") params.set("group", "genre");
  const tag = input.viewTag?.trim();
  if (tag) params.set("tag", tag);
  const notTag = input.viewNotTag?.trim();
  if (notTag) params.set("notTag", notTag);
  const page = Number(input.page);
  if (Number.isInteger(page) && page > 1) params.set("page", String(page));
  params.set("saved", input.saved);
  return `/tbr?${params.toString()}`;
}

// The view fields a TBR row's form sends back.
export function tbrViewFromForm(formData: FormData): TbrReturnView {
  const field = (name: string) => {
    const value = formData.get(name);
    return typeof value === "string" ? value : "";
  };
  return {
    q: field("q"),
    pending: field("pending"),
    viewGenre: field("viewGenre"),
    viewTheme: field("viewTheme"),
    viewGroup: field("viewGroup"),
    viewTag: field("viewTag"),
    viewNotTag: field("viewNotTag"),
    page: field("page"),
  };
}

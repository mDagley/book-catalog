// Builds the /tbr URL to land on after a TBR action, keeping the view the
// person was on (search text and the pending-match filter) and adding the
// ?saved= confirmation code (see SavedNotice). Kept out of the server-action
// file because "use server" modules may only export async functions.
export function tbrReturnUrl(input: { q?: string; pending?: string; saved: string }): string {
  const params = new URLSearchParams();
  const q = input.q?.trim();
  if (q) params.set("q", q);
  if (input.pending === "1") params.set("pending", "1");
  params.set("saved", input.saved);
  return `/tbr?${params.toString()}`;
}

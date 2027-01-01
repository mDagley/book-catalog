import { PandaReading } from "@/components/Kawaii";

// Shown the moment you go to any page, while the server builds it (issue
// #178 follow-up). Without it, a tap on a link to a slow page (the TBR list
// is several megabytes with hundreds of books) left the old page on screen
// with no sign anything had happened, which read as a button that doesn't
// work. The masthead and tab bar stay, since they're in the layout.
export default function Loading() {
  return (
    <main className="mx-auto max-w-2xl p-4">
      <div role="status" className="flex flex-col items-center gap-2 py-12 text-center">
        <PandaReading className="loading-bob h-24 w-24" />
        <p className="font-hand text-xl text-foreground-muted">Opening the page…</p>
      </div>
    </main>
  );
}

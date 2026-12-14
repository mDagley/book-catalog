import { TicketCard } from "@/components/ui/TicketCard";

interface StatTileProps {
  label: string;
  value: number;
  /** Shown in place of the number when set, e.g. "12h 5m" or "$84.10". */
  display?: string;
  /** Renders larger, for the one number the page leads with. */
  hero?: boolean;
}

// A single headline number. Per the visualization guidance a handful of
// standalone figures is a stat tile, NOT a one-bar chart -- there is no
// magnitude comparison to make between "total books" and "total copies".
export function StatTile({ label, value, display, hero = false }: StatTileProps) {
  return (
    <TicketCard as="div" tape={hero ? "sakura" : undefined} className="p-4">
      <p
        className={
          hero
            ? "font-display text-4xl font-semibold text-foreground-strong"
            : "font-display text-2xl font-semibold text-foreground-strong"
        }
      >
        {display ?? value.toLocaleString()}
      </p>
      <p className="mt-1 text-sm text-foreground-muted">{label}</p>
    </TicketCard>
  );
}

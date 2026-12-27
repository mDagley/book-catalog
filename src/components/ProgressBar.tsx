import {
  describeFormatProgress,
  progressPercent,
  type ProgressRecord,
} from "@/lib/formatProgressFields";

// One format's progress as a line of words and, when the percent is known,
// a bar (issue #111).
export function ProgressLine({ progress }: { progress: ProgressRecord }) {
  const percent = progressPercent(progress);
  const words = describeFormatProgress(progress);
  return (
    <div className="text-sm text-foreground">
      <p>{words}</p>
      {percent !== null && (
        <div
          role="progressbar"
          aria-label={words}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(percent)}
          className="mt-1 h-2 w-full overflow-hidden rounded-full border border-perforation bg-surface"
        >
          <div className="h-full rounded-full bg-accent-strong" style={{ width: `${percent}%` }} />
        </div>
      )}
    </div>
  );
}

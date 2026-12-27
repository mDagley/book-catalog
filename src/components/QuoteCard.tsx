"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  layoutQuote,
  QUOTE_CARD_SHAPES,
  QUOTE_CARD_STYLES,
  quoteAttribution,
  quoteCardFileName,
  wrapText,
  type QuoteCardShape,
  type QuoteCardStyle,
} from "@/lib/quoteCard";
import { Button } from "@/components/ui/Button";

// A pretty, shareable picture of one saved quote (issue #109), drawn in the
// browser on a canvas: pick a color and a shape, then download it or share it
// straight from the phone. Nothing is uploaded or published; the picture is
// made on her device.

const PADDING = 110;

function fontFamily(variable: string, fallback: string): string {
  if (typeof window === "undefined") return fallback;
  const value = getComputedStyle(document.body).getPropertyValue(variable).trim();
  return value ? `${value}, ${fallback}` : fallback;
}

function drawCard(
  canvas: HTMLCanvasElement,
  { text, attribution, style, shape }: { text: string; attribution: string; style: QuoteCardStyle; shape: QuoteCardShape },
): boolean {
  const { width, height } = QUOTE_CARD_SHAPES[shape];
  const colors = QUOTE_CARD_STYLES[style];
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;
  const quoteFont = fontFamily("--font-quicksand", "ui-rounded, system-ui, sans-serif");
  const handFont = fontFamily("--font-patrick-hand", "cursive");

  // Background and a stitched (dashed) inner border, like the app's stickers.
  ctx.fillStyle = colors.background;
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = colors.accent;
  ctx.lineWidth = 6;
  ctx.setLineDash([22, 14]);
  ctx.beginPath();
  ctx.roundRect(40, 40, width - 80, height - 80, 48);
  ctx.stroke();
  ctx.setLineDash([]);

  // A big opening quote mark.
  ctx.fillStyle = colors.accent;
  ctx.font = `700 220px ${quoteFont}`;
  ctx.textBaseline = "alphabetic";
  ctx.fillText("\u201C", PADDING - 20, 250);

  // The attribution first, so the quote gets the space above it.
  ctx.font = `400 40px ${handFont}`;
  const attrLines = wrapText(attribution, width - PADDING * 2, 40, (t) => ctx.measureText(t).width).slice(0, 2);
  const attrHeight = attrLines.length * 52;

  const box = { width: width - PADDING * 2, height: height - 280 - attrHeight - 140 };
  const measure = (t: string, size: number) => {
    ctx.font = `600 ${size}px ${quoteFont}`;
    return ctx.measureText(t).width;
  };
  const layout = layoutQuote(text, box, measure);
  ctx.font = `600 ${layout.fontSize}px ${quoteFont}`;
  ctx.fillStyle = colors.ink;
  ctx.textBaseline = "top";
  const blockHeight = layout.lines.length * layout.lineHeight;
  const top = 280 + Math.max(0, (box.height - blockHeight) / 2);
  layout.lines.forEach((line, i) => ctx.fillText(line, PADDING, top + i * layout.lineHeight));

  ctx.font = `400 40px ${handFont}`;
  ctx.fillStyle = colors.ink;
  const attrTop = height - 120 - attrHeight;
  attrLines.forEach((line, i) => ctx.fillText(line, PADDING, attrTop + i * 52));
  return layout.shortened;
}

// Whether this browser can share a picture file (phones, mostly), so Share
// only shows where it works. It never changes while the page is open.
function noSubscribe(): () => void {
  return () => {};
}
let shareSupport: boolean | null = null;
function canShareFiles(): boolean {
  if (shareSupport === null) {
    try {
      const probe = new File([""], "probe.png", { type: "image/png" });
      shareSupport = typeof navigator.canShare === "function" && navigator.canShare({ files: [probe] });
    } catch {
      shareSupport = false;
    }
  }
  return shareSupport;
}

export function QuoteCard({
  text,
  location,
  entry,
}: {
  text: string;
  location: string | null;
  entry: { title: string; author: string | null };
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [style, setStyle] = useState<QuoteCardStyle>("aqua");
  const [shape, setShape] = useState<QuoteCardShape>("square");
  const [shortened, setShortened] = useState(false);
  const canShare = useSyncExternalStore(noSubscribe, canShareFiles, () => false);
  const [message, setMessage] = useState<string | null>(null);
  const attribution = quoteAttribution(entry, location);

  useEffect(() => {
    let cancelled = false;
    // Wait for the app's fonts so the card isn't drawn in a fallback face.
    void document.fonts.ready.then(() => {
      if (cancelled || !canvasRef.current) return;
      setShortened(drawCard(canvasRef.current, { text, attribution, style, shape }));
    });
    return () => {
      cancelled = true;
    };
  }, [text, attribution, style, shape]);

  function toBlob(): Promise<Blob | null> {
    const canvas = canvasRef.current;
    if (!canvas) return Promise.resolve(null);
    // toBlob hands the picture to its callback later; it returns nothing.
    return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  }

  async function download() {
    const blob = await toBlob();
    if (!blob) return setMessage("The picture couldn't be made in this browser.");
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = quoteCardFileName(entry.title);
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMessage("Downloaded the picture.");
  }

  async function share() {
    const blob = await toBlob();
    if (!blob) return setMessage("The picture couldn't be made in this browser.");
    const file = new File([blob], quoteCardFileName(entry.title), { type: "image/png" });
    try {
      await navigator.share({ files: [file], title: entry.title });
      setMessage(null);
    } catch (error) {
      // Closing the share sheet isn't a failure worth a message.
      if (error instanceof DOMException && error.name === "AbortError") return;
      setMessage("Sharing didn't work here. Download the picture instead.");
    }
  }

  const choiceClass = (on: boolean) =>
    on ? "sticker sticker-aqua text-sm" : "text-sm text-link underline";

  return (
    <div className="space-y-3">
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={`Quote card: ${text.slice(0, 200)}${text.length > 200 ? "…" : ""} ${attribution}`}
        className="h-auto w-full rounded-2xl border-2 border-perforation"
      />
      {shortened && (
        <p className="text-xs text-foreground-muted">
          This quote is too long to fit the card whole, so the card ends with “…”. The saved quote is
          unchanged.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3" role="group" aria-label="Card color">
        <span className="text-sm text-foreground">Color:</span>
        {(Object.keys(QUOTE_CARD_STYLES) as QuoteCardStyle[]).map((key) => (
          <button key={key} type="button" aria-pressed={style === key} onClick={() => setStyle(key)} className={choiceClass(style === key)}>
            {QUOTE_CARD_STYLES[key].label}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3" role="group" aria-label="Card shape">
        <span className="text-sm text-foreground">Shape:</span>
        {(Object.keys(QUOTE_CARD_SHAPES) as QuoteCardShape[]).map((key) => (
          <button key={key} type="button" aria-pressed={shape === key} onClick={() => setShape(key)} className={choiceClass(shape === key)}>
            {QUOTE_CARD_SHAPES[key].label}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" onClick={download}>
          Download picture
        </Button>
        {canShare && (
          <Button type="button" variant="secondary" onClick={share}>
            Share
          </Button>
        )}
      </div>
      {message && (
        <p role="status" className="text-sm text-foreground">
          {message}
        </p>
      )}
    </div>
  );
}

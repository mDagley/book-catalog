import { PandaStamp } from "@/components/PandaStamp";
const SIZE_CLASSES = {
  default: "h-32 w-24 rounded-xl",
  compact: "h-16 w-12 rounded-lg",
  poster: "aspect-[2/3] w-full",
} as const;

interface CoverThumbnailProps {
  coverImagePath: string | null;
  size?: keyof typeof SIZE_CLASSES;
  className?: string;
  alt?: string;
}

export function CoverThumbnail({
  coverImagePath,
  size = "default",
  className = "",
  alt = "Cover",
}: CoverThumbnailProps) {
  const sizeClass = SIZE_CLASSES[size];

  if (!coverImagePath) {
    return (
      <div
        className={`flex ${sizeClass} shrink-0 items-center justify-center border-2 border-dashed border-perforation bg-accent-soft text-foreground-muted ${className}`}
        aria-hidden="true"
        data-cover-placeholder=""
      >
        <PandaStamp className={size === "compact" ? "h-6 w-6 opacity-60" : "h-10 w-10 opacity-60"} />
      </div>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`/api/covers/${encodeURIComponent(coverImagePath)}`}
      alt={alt}
      className={`${sizeClass} shrink-0 object-cover ${className}`}
    />
  );
}

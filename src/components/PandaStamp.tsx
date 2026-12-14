interface PandaStampProps {
  className?: string;
  title?: string;
}

// The app's small panda mark, now a kawaii panda face: a round white face
// with an outline, ears and eye patches in the given color (currentColor),
// white eye dots and pink cheeks. Kept to a few simple shapes so it stays
// legible at the 16-24px sizes it's used at (the small "Read" marker on
// cards). `src/app/icon.svg` is a hand-kept static copy of the same shapes
// for the browser favicon, since a standalone icon file can't use
// `currentColor`.
export function PandaStamp({ className, title }: PandaStampProps) {
  return (
    <svg
      viewBox="0 0 32 32"
      className={className}
      fill="none"
      role={title ? "img" : "presentation"}
      aria-hidden={title ? undefined : true}
    >
      {title && <title>{title}</title>}
      <circle cx="7.5" cy="8" r="4.5" fill="currentColor" />
      <circle cx="24.5" cy="8" r="4.5" fill="currentColor" />
      <circle cx="16" cy="17.5" r="12" fill="#FFFFFF" stroke="currentColor" strokeWidth="1.8" />
      <ellipse cx="11.2" cy="17" rx="3" ry="4" transform="rotate(25 11.2 17)" fill="currentColor" />
      <ellipse cx="20.8" cy="17" rx="3" ry="4" transform="rotate(-25 20.8 17)" fill="currentColor" />
      <circle cx="11.6" cy="16.4" r="1" fill="#FFFFFF" />
      <circle cx="20.4" cy="16.4" r="1" fill="#FFFFFF" />
      <ellipse cx="8.6" cy="22.4" rx="1.9" ry="1.1" fill="#F7C8D8" />
      <ellipse cx="23.4" cy="22.4" rx="1.9" ry="1.1" fill="#F7C8D8" />
      <ellipse cx="16" cy="21.6" rx="1.6" ry="1.1" fill="currentColor" />
    </svg>
  );
}

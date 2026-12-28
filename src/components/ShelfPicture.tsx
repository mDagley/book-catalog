"use client";

import { useEffect, useRef, useState } from "react";

// A picture on a /bookshelf book: a cover picture, a spine photo, or a
// cover blurred into a wash that colors a spine. With wash, the picture
// also draws over a blurred wash of itself (a face-out cover, fitted whole;
// see .shelf-book-art and .shelf-book-wash in globals.css). If the picture
// can't be loaded, it goes away so what is drawn behind it (the plain cover,
// or the spine's title on its color) shows instead of a broken-image icon. A
// picture that failed before the page woke up is caught too.
export function ShelfPicture({ src, className, wash = false }: { src: string; className: string; wash?: boolean }) {
  const [failed, setFailed] = useState(false);
  const picture = useRef<HTMLImageElement>(null);

  useEffect(() => {
    const img = picture.current;
    if (img && img.complete && img.naturalWidth === 0) setFailed(true);
  }, []);

  if (failed) return null;
  return (
    <>
      {wash && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" loading="lazy" decoding="async" className="shelf-book-wash" />
      )}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={picture}
        src={src}
        alt=""
        loading="lazy"
        decoding="async"
        className={className}
        onError={() => setFailed(true)}
      />
    </>
  );
}

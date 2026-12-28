"use client";

import { useEffect, useRef, useState } from "react";

// A standing book's cover picture on /bookshelf: the picture fitted whole
// into the book's box over a blurred wash of itself (see .shelf-book-art and
// .shelf-book-wash in globals.css). If the picture can't be loaded, both
// go away so the plain cover behind them shows instead of a broken-image
// icon. A picture that failed before the page woke up is caught too.
export function ShelfCoverPicture({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  const art = useRef<HTMLImageElement>(null);

  useEffect(() => {
    const img = art.current;
    if (img && img.complete && img.naturalWidth === 0) setFailed(true);
  }, []);

  if (failed) return null;
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" loading="lazy" decoding="async" className="shelf-book-wash" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={art}
        src={src}
        alt=""
        loading="lazy"
        decoding="async"
        className="shelf-book-art"
        onError={() => setFailed(true)}
      />
    </>
  );
}

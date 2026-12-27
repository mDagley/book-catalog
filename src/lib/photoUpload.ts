// Photo uploads that are read by Claude's vision model (issue #109, and the
// same rules as the shelf scan in issue #108): the server checks a photo's
// real type from its first bytes, so a mislabeled upload is never sent on as
// something it isn't, and caps its size.

export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;
export type PhotoType = (typeof PHOTO_TYPES)[number];

// Largest photo a route accepts. The pages shrink photos to about 1600px on
// the long side before sending, which lands well under this.
export const MAX_PHOTO_BYTES = 8 * 1024 * 1024;

export function sniffImageType(bytes: Uint8Array): PhotoType | null {
  const starts = (...sig: number[]) => sig.every((b, i) => bytes[i] === b);
  if (starts(0xff, 0xd8, 0xff)) return "image/jpeg";
  if (starts(0x89, 0x50, 0x4e, 0x47)) return "image/png";
  if (starts(0x47, 0x49, 0x46, 0x38)) return "image/gif";
  if (
    starts(0x52, 0x49, 0x46, 0x46) &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

// Reading photos needs an Anthropic API key on the server. Without one the
// photo step is simply off and typing still works.
export function isPhotoReadingEnabled(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY?.trim());
}

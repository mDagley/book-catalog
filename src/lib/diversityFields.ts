// Labels, choices and hints for the reading diversity details and stats
// (issue #99). Imports nothing, so client components and the help page can
// use it without pulling in Prisma.

export const WORK_FORM_OPTIONS = [
  { value: "NOVEL", label: "Novel" },
  { value: "GRAPHIC", label: "Graphic novel or manga" },
  { value: "NONFICTION", label: "Nonfiction" },
  { value: "SHORT_FICTION", label: "Short fiction" },
] as const;

export type WorkFormValue = (typeof WORK_FORM_OPTIONS)[number]["value"];

export const WORK_FORM_LABELS: Record<string, string> = Object.fromEntries(
  WORK_FORM_OPTIONS.map((opt) => [opt.value, opt.label]),
);

export const AUTHOR_GENDER_OPTIONS = [
  { value: "WOMAN", label: "Woman" },
  { value: "MAN", label: "Man" },
  { value: "NONBINARY", label: "Nonbinary" },
  { value: "UNKNOWN", label: "Unknown" },
] as const;

export type AuthorGenderValue = (typeof AUTHOR_GENDER_OPTIONS)[number]["value"];

export const AUTHOR_GENDER_LABELS: Record<string, string> = Object.fromEntries(
  AUTHOR_GENDER_OPTIONS.map((opt) => [opt.value, opt.label]),
);

export const AUTHOR_POC_OPTIONS = [
  { value: "YES", label: "Yes, documented or self-identified" },
  { value: "NOT_DOCUMENTED", label: "Not documented" },
] as const;

export type AuthorPocValue = (typeof AUTHOR_POC_OPTIONS)[number]["value"];

// Offered as suggestions for the setting field; any country or region can be
// typed instead.
export const DIVERSITY_SETTING_SUGGESTIONS = [
  "USA",
  "UK",
  "Japan",
  "Canada",
  "Fictional world",
  "Space / off-world",
  "Multiple",
  "None (nonfiction)",
] as const;

// The three kinds of documented lead-character diversity the stats count.
export const LEAD_TAGS = [
  { field: "leadPoc", label: "Person of color as a lead" },
  { field: "leadLgbtq", label: "LGBTQ+ lead or major character" },
  { field: "leadDisability", label: "Disability or neurodivergence as a major trait" },
] as const;

export type LeadField = (typeof LEAD_TAGS)[number]["field"];

// Longest text a diversity field takes.
export const DIVERSITY_TEXT_MAX = 100;
export const DIVERSITY_NOTE_MAX = 1000;

// A day with at least this many books marked finished on it is taken for an
// import or backfill date rather than real finishes (issue #99: 92 books
// share Jul 12, 2026). The stats leave such days out unless asked not to.
export const BULK_DATE_MIN = 10;

export const DIVERSITY_FIELD_HINTS = {
  workForm: "Novel, graphic novel or manga, nonfiction, or short fiction.",
  setting:
    "Where it's set: a country or region, or Fictional world, Space / off-world, Multiple, or None (nonfiction).",
  translatedFrom: "The language it was translated from. Leave empty if it wasn't translated.",
  lead: "Only what is documented, such as by the author or publisher. Never guessed.",
  diversityNote: "Optional. Sources, or anything uncertain.",
  country: "Country of origin, such as USA or Japan. Co-authors each have their own.",
  gender: "As publicly documented.",
  poc: "Yes only where it's publicly documented or self-identified. Never guessed from a name, photo, surname or nationality.",
  authorNote: "Optional. Where these details came from, or anything uncertain.",
} as const;

// The labels the stats use for books and authors with nothing filled in.
export const NO_DETAILS_LABEL = "No details yet";
export const NOT_RECORDED_LABEL = "Not recorded";

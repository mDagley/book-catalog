// Priority choices for TBR books, shared by the add form (a client
// component, which can't import the Prisma-backed tbrManual module) and the
// TBR page.
export const TBR_PRIORITY_OPTIONS = [
  { value: "HIGH", label: "High" },
  { value: "MEDIUM", label: "Medium" },
  { value: "LOW", label: "Low" },
] as const;

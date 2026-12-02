// Display helpers. They only format what the API returned; they never supply values of their own.

/** "1687", "1687–1726", or null when no year is known. Astronomical years: 0 is 1 BCE. */
export function yearRange(earliest: number | null, latest: number | null): string | null {
  const y = (n: number) => (n <= 0 ? `${1 - n} BCE` : String(n));
  if (earliest === null && latest === null) return null;
  if (earliest === null) return `by ${y(latest as number)}`;
  if (latest === null || latest === earliest) return y(earliest);
  return `${y(earliest)}–${y(latest)}`;
}

const names = new Intl.DisplayNames(["en"], { type: "language", fallback: "code" });

/** An ISO 639 code's English name when the runtime knows it, otherwise the code itself. */
export function languageName(code: string): string {
  try {
    const name = names.of(code);
    return name && name !== code ? name : code;
  } catch {
    return code;
  }
}

export function sentence(s: string): string {
  return s.length === 0 ? s : s[0]?.toUpperCase() + s.slice(1).replaceAll("_", " ");
}

export const ACCESS_LABEL: Record<string, string> = {
  metadata_only: "Description only",
  unknown: "Access not yet determined",
};

export const MATCH_LABEL: Record<string, string> = {
  identifier: "Identifier match",
  text: "Word match",
  approximate: "Similar spelling",
};

export function dateTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : `${d.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

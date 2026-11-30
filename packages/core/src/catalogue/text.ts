// Text normalisation used for matching (never for display; originals are stored verbatim).

const FOLD: Record<string, string> = {
  æ: "ae",
  œ: "oe",
  ß: "ss",
  ø: "o",
  ł: "l",
  đ: "d",
  ð: "d",
  þ: "th",
  ı: "i",
};

/** Lowercase, strip diacritics and punctuation, collapse whitespace. Preserves non-Latin scripts. */
export function normalizeTitle(title: string): string {
  return title
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[æœßøłđðþı]/g, (c) => FOLD[c] ?? c)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function normalizeName(name: string): string {
  // "Newton, Isaac" and "Isaac Newton" normalise to the same token set ordering.
  const n = normalizeTitle(name);
  return n.split(" ").filter(Boolean).sort().join(" ");
}

export function tokens(s: string): Set<string> {
  return new Set(
    normalizeTitle(s)
      .split(" ")
      .filter((t) => t.length > 0),
  );
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  return inter / (a.size + b.size - inter);
}

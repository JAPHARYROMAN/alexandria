// Typed external identifiers (Doc V: aliases, never primary keys; AX-026.02).
// Values are validated and normalised before storage; invalid values are
// rejected rather than stored as if trustworthy.

export const IDENTIFIER_SCOPES = {
  isbn10: "edition",
  isbn13: "edition",
  oclc: "edition",
  lccn: "edition",
  ia: "edition",
  gutenberg: "edition",
  olid_work: "work",
  olid_edition: "edition",
  olid_author: "agent",
  orcid: "agent",
  wikidata: "any",
  doi: "any",
} as const;

export type IdentifierType = keyof typeof IDENTIFIER_SCOPES;
export type IdentifierScope = (typeof IDENTIFIER_SCOPES)[IdentifierType];

export class InvalidIdentifier extends Error {
  constructor(type: string, value: string, reason: string) {
    super(`invalid ${type} "${value}": ${reason}`);
    this.name = "InvalidIdentifier";
  }
}

function isbn10Valid(d: string): boolean {
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    const c = d[i];
    const v = c === "X" ? 10 : Number(c);
    if (c === "X" && i !== 9) return false;
    sum += v * (10 - i);
  }
  return sum % 11 === 0;
}

function isbn13Valid(d: string): boolean {
  let sum = 0;
  for (let i = 0; i < 13; i++) sum += Number(d[i]) * (i % 2 === 0 ? 1 : 3);
  return sum % 10 === 0;
}

function orcidValid(digits: string): boolean {
  // ISO 7064 11,2 over the first 15 digits.
  let total = 0;
  for (let i = 0; i < 15; i++) total = (total + Number(digits[i])) * 2;
  const r = (12 - (total % 11)) % 11;
  const check = r === 10 ? "X" : String(r);
  return digits[15] === check;
}

export function normalizeIdentifier(type: IdentifierType, raw: string): string {
  const v = raw.trim();
  const fail = (reason: string): never => {
    throw new InvalidIdentifier(type, raw, reason);
  };
  switch (type) {
    case "isbn10": {
      const d = v.replace(/[-\s]/g, "").toUpperCase();
      if (!/^\d{9}[\dX]$/.test(d)) fail("must be 10 characters (digits, final X allowed)");
      if (!isbn10Valid(d)) fail("checksum mismatch");
      return d;
    }
    case "isbn13": {
      const d = v.replace(/[-\s]/g, "");
      if (!/^97[89]\d{10}$/.test(d)) fail("must be 13 digits starting 978/979");
      if (!isbn13Valid(d)) fail("checksum mismatch");
      return d;
    }
    case "olid_work":
      if (!/^OL\d+W$/.test(v)) fail("expected OL<digits>W");
      return v;
    case "olid_edition":
      if (!/^OL\d+M$/.test(v)) fail("expected OL<digits>M");
      return v;
    case "olid_author":
      if (!/^OL\d+A$/.test(v)) fail("expected OL<digits>A");
      return v;
    case "oclc": {
      const d = v.replace(/^(?:\(OCoLC\)|ocm|ocn|on)/i, "");
      if (!/^\d{1,12}$/.test(d)) fail("expected digits");
      return String(Number(d));
    }
    case "lccn": {
      // Normalisation per LoC guidance: strip spaces, drop text after '/', zero-pad serial after hyphen.
      let d = v.replace(/\s/g, "").split("/")[0] ?? "";
      const h = /^([a-z]*\d{2,4})-(\d{1,6})$/i.exec(d);
      if (h?.[1] && h[2]) d = h[1] + h[2].padStart(6, "0");
      d = d.toLowerCase();
      if (!/^[a-z]{0,3}\d{8,10}$/.test(d)) fail("not a normalised LCCN");
      return d;
    }
    case "ia":
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]{2,100}$/.test(v)) fail("not an Internet Archive identifier");
      return v;
    case "gutenberg": {
      const d = v.replace(/^(?:ebook|etext|pg)\s*#?/i, "");
      if (!/^\d{1,6}$/.test(d) || Number(d) === 0) fail("expected a positive ebook number");
      return String(Number(d));
    }
    case "orcid": {
      const d = v
        .replace(/^https?:\/\/orcid\.org\//i, "")
        .replace(/-/g, "")
        .toUpperCase();
      if (!/^\d{15}[\dX]$/.test(d)) fail("expected 16 characters");
      if (!orcidValid(d)) fail("checksum mismatch");
      return `${d.slice(0, 4)}-${d.slice(4, 8)}-${d.slice(8, 12)}-${d.slice(12)}`;
    }
    case "wikidata":
      if (!/^Q[1-9]\d*$/.test(v)) fail("expected Q<digits>");
      return v;
    case "doi": {
      const d = v
        .replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "")
        .replace(/^doi:/i, "")
        .toLowerCase();
      if (!/^10\.\d{4,9}\/\S+$/.test(d)) fail("expected 10.<registrant>/<suffix>");
      return d;
    }
    default:
      return fail("not a known identifier type");
  }
}

/** ISBN-13 → ISBN-10, or null when there is none (only the 978 prefix has ISBN-10 forms). */
export function isbn13to10(isbn13: string): string | null {
  const d = normalizeIdentifier("isbn13", isbn13);
  if (!d.startsWith("978")) return null;
  const core = d.slice(3, 12);
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(core[i]) * (10 - i);
  const check = (11 - (sum % 11)) % 11;
  return core + (check === 10 ? "X" : String(check));
}

/** ISBN-10 → ISBN-13 (978 prefix), for matching across sources that use either form. */
export function isbn10to13(isbn10: string): string {
  const core = `978${normalizeIdentifier("isbn10", isbn10).slice(0, 9)}`;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(core[i]) * (i % 2 === 0 ? 1 : 3);
  return core + String((10 - (sum % 10)) % 10);
}

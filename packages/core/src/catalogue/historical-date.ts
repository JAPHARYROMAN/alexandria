// M01-T04 historical dates (AX-020, AX-049, Doc V "do not fabricate exact dates").
// A date is a closed interval [earliest, latest] of "date keys" plus the
// precision the source actually stated. Keys use astronomical year numbering
// (1 BCE = 0, 300 BCE = -299): key = year * 10000 + month * 100 + day, which
// orders correctly across the BCE/CE boundary because month*100+day < 10000.

export type DatePrecision =
  | "day"
  | "month"
  | "year"
  | "decade"
  | "century"
  | "millennium"
  | "range"
  | "unknown";

export interface HistoricalDate {
  earliest: number | null;
  latest: number | null;
  precision: DatePrecision;
  circa: boolean;
  /** The statement as received; never rewritten. */
  sourceText: string;
}

export class InvalidHistoricalDate extends Error {
  constructor(input: string, reason: string) {
    super(`cannot interpret date "${input}": ${reason}`);
    this.name = "InvalidHistoricalDate";
  }
}

/** Reference year for "years ago / before present" (radiocarbon BP convention). */
export const BEFORE_PRESENT_EPOCH = 1950;

export function dateKey(year: number, month: number, day: number): number {
  return year * 10000 + month * 100 + day;
}

export function keyYear(key: number): number {
  return Math.floor(key / 10000);
}

/** Month*100+day part of a key (safe for negative/BCE keys, unlike %). */
export function keyMonthDay(key: number): number {
  return key - keyYear(key) * 10000;
}

function isLeap(y: number): boolean {
  // Proleptic Gregorian on astronomical years.
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  return [31, isLeap(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 0;
}

function yearSpan(fromYear: number, toYear: number): [number, number] {
  return [dateKey(fromYear, 1, 1), dateKey(toYear, 12, 31)];
}

/** Converts a year stated with an era to astronomical numbering. */
function toAstronomical(year: number, bce: boolean): number {
  if (!Number.isInteger(year) || year < 0) throw new Error("year must be a non-negative integer");
  if (bce) {
    if (year === 0) throw new Error("there is no year 0 BCE");
    return 1 - year;
  }
  if (year === 0) throw new Error("there is no year 0 CE (use astronomical notation explicitly)");
  return year;
}

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];

const CIRCA = /^(?:c\.|ca\.|circa|approx\.?|approximately|about|~)\s*/i;
const BCE = /\s*(?:bce|b\.c\.e\.|bc|b\.c\.)$/i;
const CE = /\s*(?:ce|c\.e\.|ad|a\.d\.)$/i;
const AD_PREFIX = /^(?:ad|a\.d\.)\s+/i;
const UNKNOWN = /^(?:|unknown|undated|n\.\s?d\.|s\.\s?d\.|\?+)$/i;

/** Full month name or an abbreviation of at least three letters ("oct", "sept"). */
function monthNumber(word: string): number {
  const mo = MONTHS.findIndex((name) => name.startsWith(word)) + 1;
  if (word.length < 3 || mo === 0) throw new Error("unrecognised month name");
  return mo;
}

function ordinal(n: string): number {
  const v = Number.parseInt(n, 10);
  if (!Number.isFinite(v) || v < 1) throw new Error("ordinal must be >= 1");
  return v;
}

interface Era {
  text: string;
  bce: boolean;
  explicit: boolean;
}

function splitEra(s: string): Era {
  if (BCE.test(s)) return { text: s.replace(BCE, "").trim(), bce: true, explicit: true };
  if (CE.test(s)) return { text: s.replace(CE, "").trim(), bce: false, explicit: true };
  if (AD_PREFIX.test(s)) return { text: s.replace(AD_PREFIX, "").trim(), bce: false, explicit: true };
  return { text: s.trim(), bce: false, explicit: false };
}

/** Parses a single (non-range) statement; returns earliest/latest keys and precision. */
function parseSingle(raw: string, inheritedBce: boolean): { e: number; l: number; p: DatePrecision } {
  const era = splitEra(raw);
  const bce = era.explicit ? era.bce : inheritedBce;
  const s = era.text.toLowerCase();

  let m = /^(\d{1,2})(?:st|nd|rd|th)\s+century$/.exec(s);
  if (m?.[1]) {
    const n = ordinal(m[1]);
    const [from, to] = bce
      ? [toAstronomical(n * 100, true), toAstronomical((n - 1) * 100 + 1, true)]
      : [(n - 1) * 100 + 1, n * 100];
    const [e, l] = yearSpan(from, to);
    return { e, l, p: "century" };
  }
  m = /^(\d{1,2})(?:st|nd|rd|th)\s+millennium$/.exec(s);
  if (m?.[1]) {
    const n = ordinal(m[1]);
    const [from, to] = bce
      ? [toAstronomical(n * 1000, true), toAstronomical((n - 1) * 1000 + 1, true)]
      : [(n - 1) * 1000 + 1, n * 1000];
    const [e, l] = yearSpan(from, to);
    return { e, l, p: "millennium" };
  }
  m = /^(\d{1,4})0s$/.exec(s);
  if (m?.[1] !== undefined) {
    const base = Number.parseInt(`${m[1]}0`, 10);
    // "1800s" is ambiguous (decade or century): take the wider, century reading.
    const isCentury = base % 100 === 0;
    const width = isCentury ? 100 : 10;
    if (bce) {
      // "the 1st-century-style 300s BCE": 399..300 BCE
      const [e, l] = yearSpan(toAstronomical(base + width - 1, true), toAstronomical(base, true));
      return { e, l, p: isCentury ? "century" : "decade" };
    }
    if (base === 0) throw new Error("decade 0s is ambiguous");
    const [e, l] = yearSpan(base, base + width - 1);
    return { e, l, p: isCentury ? "century" : "decade" };
  }
  m = /^(\d{1,4})-(\d{2})-(\d{2})$/.exec(s);
  if (m?.[1] && m[2] && m[3]) {
    if (bce) throw new Error("day-precision BCE dates are not supported in this form");
    const y = toAstronomical(Number(m[1]), false);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (mo < 1 || mo > 12) throw new Error("month out of range");
    if (d < 1 || d > daysInMonth(y, mo)) throw new Error("day out of range");
    const k = dateKey(y, mo, d);
    return { e: k, l: k, p: "day" };
  }
  m = /^(\d{1,4})-(\d{2})$/.exec(s);
  if (m?.[1] && m[2]) {
    if (bce) throw new Error("month-precision BCE dates are not supported in this form");
    const y = toAstronomical(Number(m[1]), false);
    const tail = Number(m[2]);
    // "1914-18" is a bibliographic abbreviated range; "1972-05" is ISO year-month. When the tail
    // exceeds the year's last two digits ("1910-12") the abbreviated-range reading is possible: take
    // the interval covering every plausible reading rather than guess the narrower one (Doc V).
    if (tail > y % 100) {
      const endYear = y - (y % 100) + tail;
      return { e: dateKey(y, 1, 1), l: dateKey(endYear, 12, 31), p: "range" };
    }
    if (tail < 1 || tail > 12) throw new Error("month out of range");
    return { e: dateKey(y, tail, 1), l: dateKey(y, tail, daysInMonth(y, tail)), p: "month" };
  }
  // Day-precision forms with a month name, as catalogues write them: "January 1, 1966",
  // "Oct 03, 2008", "25 December 1642" (all observed in Open Library records, M02-T04).
  m = /^([a-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{1,4})$/.exec(s);
  const dmy = m ? null : /^(\d{1,2})\s+([a-z]{3,9})\.?,?\s+(\d{1,4})$/.exec(s);
  if ((m?.[1] && m[2] && m[3]) || (dmy?.[1] && dmy[2] && dmy[3])) {
    const [word, day, year] = m ? [m[1], m[2], m[3]] : [dmy?.[2], dmy?.[1], dmy?.[3]];
    const mo = monthNumber(word ?? "");
    if (bce) throw new Error("day-precision BCE dates are not supported in this form");
    const y = toAstronomical(Number(year), false);
    const d = Number(day);
    if (d < 1 || d > daysInMonth(y, mo)) throw new Error("day out of range");
    const k = dateKey(y, mo, d);
    return { e: k, l: k, p: "day" };
  }
  m = /^([a-z]{3,9})\.?\s+(\d{1,4})$/.exec(s);
  if (m?.[1] && m[2]) {
    const mo = monthNumber(m[1]);
    if (bce) throw new Error("month-precision BCE dates are not supported in this form");
    const y = toAstronomical(Number(m[2]), false);
    return { e: dateKey(y, mo, 1), l: dateKey(y, mo, daysInMonth(y, mo)), p: "month" };
  }
  m = /^(\d{1,6})$/.exec(s);
  if (m?.[1]) {
    const y = toAstronomical(Number(m[1]), bce);
    const [e, l] = yearSpan(y, y);
    return { e, l, p: "year" };
  }
  throw new Error("unrecognised form");
}

const DEEP_TIME = /^(\d+(?:\.\d+)?)\s*(ka|ma|ga|thousand years ago|million years ago|billion years ago)$/i;
const DEEP_SCALE: Record<string, number> = {
  ka: 1e3,
  "thousand years ago": 1e3,
  ma: 1e6,
  "million years ago": 1e6,
  ga: 1e9,
  "billion years ago": 1e9,
};

export function parseHistoricalDate(input: string): HistoricalDate {
  const sourceText = input;
  let s = input.trim().replace(/[–—]/g, "-").replace(/\s+/g, " ");
  if (UNKNOWN.test(s))
    return { earliest: null, latest: null, precision: "unknown", circa: false, sourceText };

  let circa = false;
  if (CIRCA.test(s)) {
    circa = true;
    s = s.replace(CIRCA, "");
  }
  try {
    const deep = DEEP_TIME.exec(s);
    if (deep?.[1] && deep[2]) {
      // Precision implied by stated significant digits: "4.5 Ga" means 4.45–4.55 Ga. Trailing zeros of a
      // whole number are not taken as significant ("1000 ka" is read as coarsely as "1 Ma").
      const value = deep[1];
      const scale = DEEP_SCALE[deep[2].toLowerCase()] ?? 0;
      const unit = value.includes(".")
        ? 10 ** -(value.split(".")[1]?.length ?? 0)
        : 10 ** (/0*$/.exec(value)?.[0].length ?? 0);
      const half = (scale * unit) / 2;
      const center = Number(value) * scale;
      const fromYear = Math.round(BEFORE_PRESENT_EPOCH - (center + half));
      const toYear = Math.round(BEFORE_PRESENT_EPOCH - (center - half));
      const [e, l] = yearSpan(fromYear, toYear);
      return { earliest: e, latest: l, precision: "range", circa: true, sourceText };
    }

    const between = /^between (.+) and (.+)$/i.exec(s);
    const rangeParts = between ? [between[1] ?? "", between[2] ?? ""] : splitRange(s);
    if (rangeParts) {
      const [a, b] = rangeParts as [string, string];
      const endEra = splitEra(b);
      const startEra = splitEra(a);
      // An era written only at the end applies to both ends ("300-250 BCE").
      const inherited = endEra.explicit && !startEra.explicit ? endEra.bce : false;
      const first = parseSingle(a, inherited);
      const second = parseSingle(b, false);
      if (first.e > second.l) throw new Error("range start is after range end");
      return { earliest: first.e, latest: second.l, precision: "range", circa, sourceText };
    }
    const single = parseSingle(s, false);
    return { earliest: single.e, latest: single.l, precision: single.p, circa, sourceText };
  } catch (e) {
    throw new InvalidHistoricalDate(input, (e as Error).message);
  }
}

/** Splits "1650-1700" style ranges; leaves ISO "1972-05" / "1850-03-14" alone. */
function splitRange(s: string): [string, string] | null {
  if (/^\d{1,4}-\d{2}(-\d{2})?$/.test(s)) return null;
  const m = /^(.+?)\s*(?:-|\bto\b)\s*(.+)$/i.exec(s);
  if (!m?.[1] || !m[2]) return null;
  return [m[1], m[2]];
}

function formatYear(y: number): string {
  return y <= 0 ? `${1 - y} BCE` : `${y}`;
}

function ordinalSuffix(n: number): string {
  const t = n % 100;
  if (t >= 11 && t <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
}

/** Text for a decade/century/millennium interval that parses back to the same interval and precision. */
function formatSpan(ey: number, ly: number, precision: DatePrecision): string | null {
  const width = ly - ey + 1;
  const ce = ey >= 1;
  const bce = ly <= 0;
  if (precision === "decade" && width === 10) {
    if (ce && ey % 10 === 0) return `${ey}s`;
    if (bce && (1 - ly) % 10 === 0) return `${1 - ly}s BCE`;
  }
  if (precision === "century" && width === 100) {
    if (ce && ey % 100 === 0) return `${ey}s`;
    if (ce && ey % 100 === 1) return `${ordinalSuffix((ey - 1) / 100 + 1)} century`;
    if (bce && (1 - ly) % 100 === 0) return `${1 - ly}s BCE`;
    if (bce && (1 - ly) % 100 === 1) return `${ordinalSuffix((1 - ey) / 100)} century BCE`;
  }
  if (precision === "millennium" && width === 1000) {
    if (ce && ey % 1000 === 1) return `${ordinalSuffix((ey - 1) / 1000 + 1)} millennium`;
    if (bce && (1 - ly) % 1000 === 1) return `${ordinalSuffix((1 - ey) / 1000)} millennium BCE`;
  }
  return null;
}

/** Human-readable rendering that never claims more precision than stored. */
export function formatHistoricalDate(d: HistoricalDate): string {
  if (d.precision === "unknown" || d.earliest === null || d.latest === null) return "Date unknown";
  const ey = keyYear(d.earliest);
  const ly = keyYear(d.latest);
  const prefix = d.circa ? "c. " : "";
  const pad = (n: number) => String(n).padStart(2, "0");
  switch (d.precision) {
    case "day":
      return `${prefix}${ey}-${pad(Math.floor(keyMonthDay(d.earliest) / 100))}-${pad(keyMonthDay(d.earliest) % 100)}`;
    case "month": {
      const mo = Math.floor(keyMonthDay(d.earliest) / 100);
      // ISO "YYYY-MM" only where it cannot be read as an abbreviated range (e.g. not "1910-12").
      if (mo <= ey % 100) return `${prefix}${ey}-${pad(mo)}`;
      const name = MONTHS[mo - 1] ?? "";
      return `${prefix}${name.charAt(0).toUpperCase()}${name.slice(1)} ${ey}`;
    }
    case "year":
      return `${prefix}${formatYear(ey)}`;
    default:
      return `${prefix}${formatSpan(ey, ly, d.precision) ?? `${formatYear(ey)} – ${formatYear(ly)}`}`;
  }
}

export function overlaps(a: HistoricalDate, b: HistoricalDate): boolean | null {
  if (a.earliest === null || a.latest === null || b.earliest === null || b.latest === null) return null;
  return a.earliest <= b.latest && b.earliest <= a.latest;
}

/** Column values for a `<prefix>_{earliest,latest,precision,circa,text}` group (see 0001 migration). */
export function toColumns(
  d: HistoricalDate | null,
): [number | null, number | null, string | null, boolean | null, string | null] {
  if (d === null) return [null, null, null, null, null];
  return [d.earliest, d.latest, d.precision, d.precision === "unknown" ? null : d.circa, d.sourceText];
}

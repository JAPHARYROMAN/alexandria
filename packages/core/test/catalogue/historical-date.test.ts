// M01-T04 acceptance tests.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  dateKey,
  daysInMonth,
  formatHistoricalDate,
  InvalidHistoricalDate,
  keyMonthDay,
  overlaps,
  parseHistoricalDate,
  toColumns,
} from "../../src/catalogue/historical-date.ts";
import { freshDb } from "../helpers.ts";

describe("historical dates (M01-T04)", () => {
  const cases: Array<[string, number | null, number | null, string, boolean]> = [
    ["1687", dateKey(1687, 1, 1), dateKey(1687, 12, 31), "year", false],
    ["c. 300 BCE", dateKey(-299, 1, 1), dateKey(-299, 12, 31), "year", true],
    ["1850s", dateKey(1850, 1, 1), dateKey(1859, 12, 31), "decade", false],
    ["3rd century BCE", dateKey(-299, 1, 1), dateKey(-200, 12, 31), "century", false],
    ["17th century", dateKey(1601, 1, 1), dateKey(1700, 12, 31), "century", false],
    ["unknown", null, null, "unknown", false],
    ["1972-05", dateKey(1972, 5, 1), dateKey(1972, 5, 31), "month", false],
    ["1859-11-24", dateKey(1859, 11, 24), dateKey(1859, 11, 24), "day", false],
    ["1650-1700", dateKey(1650, 1, 1), dateKey(1700, 12, 31), "range", false],
    ["300–250 BCE", dateKey(-299, 1, 1), dateKey(-249, 12, 31), "range", false],
    ["between 1200 and 1250", dateKey(1200, 1, 1), dateKey(1250, 12, 31), "range", false],
    ["AD 1066", dateKey(1066, 1, 1), dateKey(1066, 12, 31), "year", false],
    ["1st millennium BCE", dateKey(-999, 1, 1), dateKey(0, 12, 31), "millennium", false],
    ["1800s", dateKey(1800, 1, 1), dateKey(1899, 12, 31), "century", false],
    // Review L1: abbreviated ranges, and "1910-12" read widely (Dec 1910 or 1910–1912).
    ["1914-18", dateKey(1914, 1, 1), dateKey(1918, 12, 31), "range", false],
    ["1910-12", dateKey(1910, 1, 1), dateKey(1912, 12, 31), "range", false],
    ["December 1910", dateKey(1910, 12, 1), dateKey(1910, 12, 31), "month", false],
    ["Sept. 1859", dateKey(1859, 9, 1), dateKey(1859, 9, 30), "month", false],
    // M02-T04: day forms with month names, each observed in recorded Open Library data.
    ["January 1, 1966", dateKey(1966, 1, 1), dateKey(1966, 1, 1), "day", false],
    ["March 20, 1995", dateKey(1995, 3, 20), dateKey(1995, 3, 20), "day", false],
    ["Oct 03, 2008", dateKey(2008, 10, 3), dateKey(2008, 10, 3), "day", false],
    ["25 December 1642", dateKey(1642, 12, 25), dateKey(1642, 12, 25), "day", false],
    ["20 March 1727", dateKey(1727, 3, 20), dateKey(1727, 3, 20), "day", false],
  ];
  for (const [input, e, l, p, circa] of cases) {
    test(`parses "${input}" without adding precision`, () => {
      const d = parseHistoricalDate(input);
      assert.equal(d.earliest, e);
      assert.equal(d.latest, l);
      assert.equal(d.precision, p);
      assert.equal(d.circa, circa);
      assert.equal(d.sourceText, input, "source text is preserved verbatim");
    });
  }

  test("deep time is a range derived from stated significant digits", () => {
    const d = parseHistoricalDate("4.5 Ga");
    assert.equal(d.precision, "range");
    assert.equal(d.circa, true);
    assert.ok(d.earliest !== null && d.latest !== null);
    // 4.45–4.55 billion years before 1950.
    assert.equal(Math.floor(d.earliest / 10000), 1950 - 4_550_000_000);
    assert.equal(Math.floor(d.latest / 10000), 1950 - 4_450_000_000);
  });

  test("deep time: trailing zeros are not significant (review L1)", () => {
    const width = (s: string) => {
      const d = parseHistoricalDate(s);
      return Math.floor((d.latest ?? 0) / 10000) - Math.floor((d.earliest ?? 0) / 10000);
    };
    assert.equal(width("1000 ka"), width("1 Ma"));
    assert.equal(width("1 Ma"), 1_000_000);
    assert.equal(width("1.0 Ma"), 100_000, "a stated decimal is significant");
  });

  test("rejects malformed and impossible dates instead of guessing", () => {
    for (const bad of [
      "1972-13",
      "1971-02-29",
      "0 BCE",
      "next Tuesday",
      "1700-1650",
      "12th of never",
      // M02-T04: malformed values seen in Open Library, and impossible month-name days.
      "xxxx",
      "/1993",
      "February 30, 1990",
      "31 April 2001",
      "Ma 3, 1990",
      "Smarch 3, 1990",
      "March 3, 300 BCE",
    ]) {
      assert.throws(() => parseHistoricalDate(bad), InvalidHistoricalDate, bad);
    }
  });

  test("leap years follow the proleptic Gregorian calendar", () => {
    assert.equal(daysInMonth(2000, 2), 29);
    assert.equal(daysInMonth(1900, 2), 28);
    assert.doesNotThrow(() => parseHistoricalDate("2024-02-29"));
  });

  test("ordering and overlap are correct across the BCE/CE boundary", () => {
    const bce = parseHistoricalDate("1st century BCE");
    const ce = parseHistoricalDate("1st century");
    assert.ok(bce.latest !== null && ce.earliest !== null && bce.latest < ce.earliest);
    assert.equal(overlaps(bce, ce), false);
    assert.equal(overlaps(parseHistoricalDate("50 BCE"), bce), true);
    assert.equal(overlaps(parseHistoricalDate("unknown"), ce), null, "unknown never claims overlap or not");
    const keys = ["300 BCE", "1 BCE", "1", "1687"].map((s) => parseHistoricalDate(s).earliest ?? Number.NaN);
    assert.deepEqual(
      [...keys].sort((a, b) => a - b),
      keys,
    );
  });

  test("property: format → parse round-trips for 2,000 generated dates and never gains precision", () => {
    let seed = 20261130;
    const rand = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed % n;
    };
    const ord = (n: number) =>
      n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
    const months = [
      "Jan",
      "February",
      "Mar.",
      "april",
      "May",
      "June",
      "Jul",
      "Aug",
      "Sep",
      "October",
      "Nov",
      "Dec",
    ];
    for (let i = 0; i < 2000; i++) {
      const kind = rand(9);
      const year = kind === 0 ? -rand(5000) : 1 + rand(2100); // astronomical; 0 = 1 BCE
      const n = 1 + rand(30);
      const inputs = [
        `${1 - year} BCE`,
        String(year),
        `${year}-${String(1 + rand(12)).padStart(2, "0")}`,
        `${Math.max(1, Math.floor(year / 10)) * 10}s`, // decade or "1800s"-style century
        `${n}${ord(n)} century${rand(2) ? " BCE" : ""}`,
        `${1 + rand(5)}${ord(1 + rand(5))} millennium${rand(2) ? " BCE" : ""}`.replace(
          /(\d)(st|nd|rd|th)/,
          (_, d) => `${d}${ord(Number(d))}`,
        ),
        `${year}-${year + rand(300)}`,
        `${months[rand(12)]} ${year}`,
        `${(rand(50) + 1) * 10}s BCE`,
      ];
      const input = inputs[kind] as string;
      const d = parseHistoricalDate(input);
      const again = parseHistoricalDate(formatHistoricalDate(d));
      assert.equal(again.earliest, d.earliest, input);
      assert.equal(again.latest, d.latest, input);
      assert.equal(again.precision, d.precision, input);
      if (d.precision === "year") {
        assert.equal(keyMonthDay(d.earliest ?? 0), 101, `${input}: year precision must span from Jan 1`);
        assert.equal(keyMonthDay(d.latest ?? 0), 1231, `${input}: year precision must span to Dec 31`);
      }
    }
  });

  test("database accepts valid groups and rejects inconsistent ones", async () => {
    const db = await freshDb();
    const insert = (cols: ReturnType<typeof toColumns>) =>
      db.query(
        `insert into work(title, title_normalized, created_earliest, created_latest, created_precision, created_circa, created_text)
         values ('t', 't', $1, $2, $3, $4, $5)`,
        cols,
      );
    await insert(toColumns(parseHistoricalDate("c. 300 BCE")));
    await insert(toColumns(parseHistoricalDate("unknown")));
    await insert(toColumns(null));
    await assert.rejects(insert([20000101, 19990101, "year", false, "bad"]), /check constraint/);
    await assert.rejects(insert([null, null, "year", false, "fabricated precision"]), /check constraint/);
    await assert.rejects(insert([1, 2, "approximately", false, "x"]), /check constraint/);
    await db.close();
  });
});

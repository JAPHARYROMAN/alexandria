import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  IDENTIFIER_SCOPES,
  InvalidIdentifier,
  isbn10to13,
  normalizeIdentifier,
} from "../../src/catalogue/identifiers.ts";
import { normalizeName, normalizeTitle } from "../../src/catalogue/text.ts";
import { freshDb } from "../helpers.ts";

describe("typed identifiers", () => {
  test("normalises valid values", () => {
    assert.equal(normalizeIdentifier("isbn10", "0-306-40615-2"), "0306406152");
    assert.equal(normalizeIdentifier("isbn13", "978-0-306-40615-7"), "9780306406157");
    assert.equal(isbn10to13("0306406152"), "9780306406157");
    assert.equal(
      normalizeIdentifier("orcid", "https://orcid.org/0000-0002-1825-0097"),
      "0000-0002-1825-0097",
    );
    assert.equal(normalizeIdentifier("doi", "https://doi.org/10.1000/XYZ123"), "10.1000/xyz123");
    assert.equal(normalizeIdentifier("olid_work", "OL104736W"), "OL104736W");
    assert.equal(normalizeIdentifier("oclc", "(OCoLC)000123"), "123");
    assert.equal(normalizeIdentifier("lccn", "n78-890351"), "n78890351");
    assert.equal(normalizeIdentifier("gutenberg", "eBook #1228"), "1228");
  });

  test("rejects invalid values rather than storing them", () => {
    const bad: Array<[keyof typeof IDENTIFIER_SCOPES, string]> = [
      ["isbn10", "0306406153"],
      ["isbn13", "9780306406158"],
      ["orcid", "0000-0002-1825-0098"],
      ["olid_work", "OL104736M"],
      ["doi", "not-a-doi"],
      ["gutenberg", "0"],
    ];
    for (const [t, v] of bad) assert.throws(() => normalizeIdentifier(t, v), InvalidIdentifier, `${t}:${v}`);
  });

  test("code identifier scopes match the database lookup table", async () => {
    const db = await freshDb();
    const { rows } = await db.query<{ code: string; scope: string }>(
      "select code, scope from identifier_type",
    );
    assert.deepEqual(Object.fromEntries(rows.map((r) => [r.code, r.scope])), { ...IDENTIFIER_SCOPES });
    await db.close();
  });

  test("text normalisation preserves non-Latin scripts and strips diacritics", () => {
    assert.equal(
      normalizeTitle("Philosophiæ Naturalis Principia Mathematica!"),
      "philosophiae naturalis principia mathematica",
    );
    assert.equal(normalizeTitle("Ἰλιάς"), "ιλιας");
    assert.equal(normalizeTitle("论语"), "论语");
    assert.equal(normalizeName("Newton, Isaac"), normalizeName("Isaac Newton"));
  });
});

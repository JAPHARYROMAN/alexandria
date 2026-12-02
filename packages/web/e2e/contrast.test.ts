// M03-T06 acceptance: the contrast of the design tokens meets WCAG 2.2 AA, computed from globals.css.
// With ALEXANDRIA_A11Y_EVIDENCE=<dir> the computed table is written there (contrast-tokens.json).
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { CSS_PATH, colourTokens, contrast, DECORATIVE, PAIRS, REQUIRED } from "./contrast-pairs.ts";

test("the contrast formula gives WCAG's reference values", () => {
  assert.equal(contrast("#000000", "#ffffff"), 21);
  assert.equal(contrast("#ffffff", "#ffffff"), 1);
  // #767676 on white is the usual AA boundary example: 4.54:1.
  assert.equal(Math.round(contrast("#767676", "#ffffff") * 100) / 100, 4.54);
});

test("every colour pair of the design tokens meets its WCAG 2.2 AA ratio", () => {
  const tokens = colourTokens();
  const table = PAIRS.map((p) => {
    const fg = tokens[p.fg];
    const bg = tokens[p.bg];
    assert.ok(fg && bg, `${p.fg} on ${p.bg}: both are tokens in globals.css`);
    const ratio = Math.round(contrast(fg, bg) * 100) / 100;
    return {
      ...p,
      fgHex: fg,
      bgHex: bg,
      ratio,
      required: REQUIRED[p.kind],
      passes: ratio >= REQUIRED[p.kind],
    };
  });
  const dir = process.env.ALEXANDRIA_A11Y_EVIDENCE;
  if (dir) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, "contrast-tokens.json"),
      `${JSON.stringify({ standard: "WCAG 2.2 AA", tokens, decorative: DECORATIVE, pairs: table }, null, 2)}\n`,
    );
  }
  const failing = table.filter((t) => !t.passes).map((t) => `${t.fg} on ${t.bg}: ${t.ratio} < ${t.required}`);
  assert.deepEqual(failing, []);
});

test("every colour token is measured in a pair or recorded as decorative", () => {
  const tokens = Object.keys(colourTokens());
  assert.ok(tokens.length >= 10, "tokens were read");
  const used = new Set(PAIRS.flatMap((p) => [p.fg, p.bg]));
  const unaccounted = tokens.filter((t) => !used.has(t) && !(t in DECORATIVE));
  assert.deepEqual(unaccounted, []);
  const stale = Object.keys(DECORATIVE).filter((t) => !tokens.includes(t));
  assert.deepEqual(stale, [], "decorative entries name existing tokens");
});

test("the stylesheet uses no colour outside the tokens", () => {
  const css = readFileSync(CSS_PATH, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = css.replace(/:root\s*\{[\s\S]*?\n\}/, "");
  const literals = [
    ...rules.matchAll(/#[0-9a-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla|oklch|lab|lch|color)\(/g),
  ].map((m) => m[0]);
  assert.deepEqual(literals, [], "colours outside :root");
  const named = [
    ...rules.matchAll(
      /\b(?:color|background(?:-color)?|border(?:-[a-z]+)?|outline(?:-color)?)\s*:\s*([^;]+);/g,
    ),
  ]
    .map((m) => m[1] as string)
    .flatMap((v) => v.match(/\b(?:white|black|red|blue|gr[ae]y|silver|navy|gold|ivory)\b/g) ?? []);
  assert.deepEqual(named, [], "named colours outside :root");
});

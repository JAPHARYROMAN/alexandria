// M03-T06: the colour pairs the stylesheet (app/globals.css) puts together, with the WCAG 2.2 ratio
// each needs. Colours are read from the tokens in globals.css, so a token change is measured again.
// Text: 4.5:1 (SC 1.4.3); large text (24 px, or 18.66 px bold): 3:1; user-interface components and
// the focus indicator against what is next to them: 3:1 (SC 1.4.11, 2.4.7).
// accessibility.test.ts checks that every text colour pair rendered on any page is in this table.
import { readFileSync } from "node:fs";
import { join } from "node:path";

export type Kind = "text" | "large-text" | "non-text";
export const REQUIRED: Record<Kind, number> = { text: 4.5, "large-text": 3, "non-text": 3 };

export interface Pair {
  fg: string;
  bg: string;
  kind: Kind;
  use: string;
}

const text = (fg: string, bg: string, use: string): Pair => ({ fg, bg, kind: "text", use });
const ui = (fg: string, bg: string, use: string): Pair => ({ fg, bg, kind: "non-text", use });

export const PAIRS: Pair[] = [
  // Body text, headings, the wordmark, form labels.
  text("ink", "surface", "body text, headings, wordmark, form labels on the page"),
  text("ink", "surface-raised", "result cards, filters, inputs and selects, secondary buttons"),
  text("ink", "surface-sunken", "labels (badges); the partial-coverage notice"),
  text("ink", "notice", "notices (explanations, merged work)"),
  text("ink", "error-surface", "error notices"),
  text("ink-muted", "surface", "hints, site header and footer, missing fields, result count"),
  text("ink-muted", "surface-raised", "result and edition metadata, placeholders, missing fields in cards"),
  text("ink-muted", "surface-sunken", "hints inside the partial-coverage notice"),
  text("link", "surface", "links on the page"),
  text("link", "surface-raised", "links in result cards; the skip link"),
  text("link", "notice", "links in notices (search without the filters)"),
  text("ink", "surface", "links on hover"),
  text("accent", "accent-soft", "accent labels: 'Similar spelling', 'Not held by this library'"),
  text("error", "error-surface", "error headings"),
  text("surface", "ink", "primary button text"),
  // Components: their boundary against what is next to them.
  ui("ink-muted", "surface", "border of the search field on the page"),
  ui("ink-muted", "surface-raised", "border of inputs and selects in the filters"),
  ui("ink", "surface", "primary button; secondary button border on the page"),
  ui("ink", "surface-raised", "secondary button border in cards; the filters disclosure marker"),
  ui("ink", "surface-sunken", "secondary button border in the partial-coverage notice"),
  ui("ink", "notice", "secondary button border in notices"),
  ui("ink", "error-surface", "secondary button border in error notices"),
  // Focus ring (outline drawn outside the element, against its surroundings).
  ui("focus", "surface", "focus ring on the page"),
  ui("focus", "surface-raised", "focus ring in cards and the filters"),
  ui("focus", "surface-sunken", "focus ring in the partial-coverage notice"),
  ui("focus", "notice", "focus ring in notices"),
  ui("focus", "error-surface", "focus ring in error notices"),
];

/**
 * Tokens used only for decoration. Each element they frame is identified by its own text and its
 * state is not shown by the frame, so SC 1.4.11 sets no ratio for them.
 */
export const DECORATIVE: Record<string, string> = {
  border:
    "rules under the header and over the footer, card, table and badge outlines, the filters box: each is identified by its text",
  "notice-border": "the outline of a notice, whose text is the content",
};

export const CSS_PATH = join(import.meta.dirname, "../app/globals.css");

/** The colour tokens declared in globals.css (`--color-<name>: #rrggbb`). */
export function colourTokens(css = readFileSync(CSS_PATH, "utf8")): Record<string, string> {
  const root = css.match(/:root\s*\{([\s\S]*?)\n\}/)?.[1] ?? "";
  return Object.fromEntries(
    [...root.matchAll(/--color-([\w-]+):\s*(#[0-9a-fA-F]{6})\b/g)].map((m) => [
      m[1] as string,
      (m[2] as string).toLowerCase(),
    ]),
  );
}

function channel(v: number): number {
  const s = v / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function luminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  return 0.2126 * channel(n >> 16) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

/** WCAG 2.2 contrast ratio. */
export function contrast(a: string, b: string): number {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

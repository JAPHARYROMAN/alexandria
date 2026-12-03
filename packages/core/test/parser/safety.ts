// Checks a reader document's sections independently of the parser's own tokenizer (M04-T03): every
// "<" in the output starts a tag of the allowlist with allowlisted, double-quoted attributes; tags
// balance; text holds no raw markup; and the only references are links to the document's own
// anchors or absolute http(s) links that a browser does not follow by itself.
import assert from "node:assert/strict";
import type { ReaderDocument } from "../../src/parser/document.ts";

const ELEMENTS = new Set([
  "p",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "blockquote",
  "ul",
  "ol",
  "li",
  "dl",
  "dt",
  "dd",
  "pre",
  "hr",
  "br",
  "table",
  "caption",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "th",
  "td",
  "figure",
  "figcaption",
  "div",
  "a",
  "abbr",
  "b",
  "i",
  "em",
  "strong",
  "u",
  "s",
  "del",
  "ins",
  "small",
  "sub",
  "sup",
  "span",
  "cite",
  "q",
  "code",
  "kbd",
  "samp",
  "var",
  "dfn",
  "mark",
  "ruby",
  "rt",
  "rp",
]);
const ATTRIBUTES = new Set([
  "id",
  "lang",
  "dir",
  "title",
  "colspan",
  "rowspan",
  "scope",
  "start",
  "type",
  "reversed",
  "href",
  "rel",
]);
const VOID = new Set(["br", "hr"]);
const TAG = /<(\/?)([a-z][a-z0-9]*)((?: [a-z]+="[^"<>]*")*)(\/?)>/g;
const ATTRIBUTE = / ([a-z]+)="([^"<>]*)"/g;

export function assertSafe(doc: ReaderDocument): void {
  const anchors = new Set<string>(doc.sections.map((s) => s.anchor));
  for (const s of doc.sections)
    for (const m of s.xhtml.matchAll(/ id="([^"]+)"/g)) anchors.add(m[1] as string);
  for (const section of doc.sections) {
    const x = section.xhtml;
    assert.doesNotMatch(x.replace(TAG, ""), /[<>]/, `raw markup in the text of ${section.anchor}`);
    const stack: string[] = [];
    for (const m of x.matchAll(TAG)) {
      const [, close, name, attrs, selfClose] = m as unknown as [string, string, string, string, string];
      assert.ok(ELEMENTS.has(name), `element <${name}> is not allowed`);
      if (close) {
        assert.equal(stack.pop(), name, `</${name}> closes another element`);
        continue;
      }
      assert.equal(Boolean(selfClose), VOID.has(name), `<${name}> void form`);
      for (const [, attr, value] of attrs.matchAll(ATTRIBUTE) as IterableIterator<[string, string, string]>) {
        assert.ok(ATTRIBUTES.has(attr), `attribute ${attr} is not allowed`);
        assert.doesNotMatch(value, /url\(|javascript:|vbscript:|data:/i, `${attr}="${value}"`);
        if (attr === "href") {
          if (value.startsWith("#")) assert.ok(anchors.has(value.slice(1)), `href ${value} has no target`);
          else assert.match(value, /^https?:\/\/[^\s]+$/, `href ${value}`);
        }
        if (attr === "rel") assert.equal(value, "nofollow noopener noreferrer");
      }
      if (!selfClose) stack.push(name);
    }
    assert.deepEqual(stack, [], `unclosed elements in ${section.anchor}`);
  }
}

// M04-T03: parsing the same input twice gives the same output hash; the reader document has stable
// anchors, a table of contents and its manifest fields. Inputs are SYNTHETIC; each parse runs in the
// isolated process.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import type { ReaderDocument } from "../../src/parser/document.ts";
import { PARSER_NAME, PARSER_VERSION } from "../../src/parser/limits.ts";
import { type RunResult, runParser } from "../../src/processing/run-parser.ts";
import { assertSafe } from "./safety.ts";
import { buildEpub, xhtml } from "./zip-builder.ts";

const enc = (s: string) => new TextEncoder().encode(s);
type Ok = Extract<RunResult, { status: "ok" }>;
async function parse(bytes: Uint8Array, mediaType: string): Promise<Ok> {
  const r = await runParser(bytes, mediaType);
  assert.equal(r.status, "ok", JSON.stringify(r).slice(0, 300));
  assertSafe((r as Ok).document);
  return r as Ok;
}

const TEXT = enc(
  "SYNTHETIC test text\n\nCHAPTER I.\n\nIt was the first line\nand its second line.\r\n\r\nCHAPTER II\n\nAnother  paragraph.\n",
);
const HTML = enc(
  '<html lang="fr"><head><title>Essai SYNTHETIC</title></head><body><h1>Livre</h1><h2 id="c1">Chapitre 1</h2><p>Un <a href="#c2">renvoi</a>.</p><h2 id="c2">Chapitre 2</h2><p>Fin.</p></body></html>',
);
const NAV_EPUB = buildEpub({
  title: "SYNTHETIC nav book",
  language: "de",
  chapters: [
    [
      "text/one.xhtml",
      xhtml(
        '<h1>Eins</h1><p>Erster.</p><h2 id="a">Abschnitt</h2><p>Mehr, <a href="two.xhtml#z">zwei</a>.</p>',
      ),
    ],
    ["text/two.xhtml", xhtml('<h1>Zwei</h1><p id="z">Ziel.</p>')],
  ],
  nav: '<li><a href="text/one.xhtml">Part one</a><ol><li><a href="text/one.xhtml#a">Section A</a></li></ol></li><li><a href="text/two.xhtml">Part two</a></li><li><a href="missing.xhtml">Gone</a></li>',
});
const NCX_EPUB = buildEpub({
  chapters: [
    ["c1.xhtml", xhtml("<h2>First</h2><p>1</p>")],
    ["c2.xhtml", xhtml('<h2>Second</h2><p id="p">2</p>')],
  ],
  ncx: '<navPoint id="n1" playOrder="1"><navLabel><text>One</text></navLabel><content src="c1.xhtml"/><navPoint id="n2" playOrder="2"><navLabel><text>Two, deeper</text></navLabel><content src="c2.xhtml#p"/></navPoint></navPoint>',
});

test("the same input parsed twice, in two processes, gives the same bytes and output hash", async () => {
  for (const [bytes, type] of [
    [TEXT, "text/plain"],
    [HTML, "text/html"],
    [NAV_EPUB, "application/epub+zip"],
    [NCX_EPUB, "application/epub+zip"],
  ] as const) {
    const a = await parse(bytes, type);
    const b = await parse(bytes, type);
    assert.deepEqual(a.bytes, b.bytes, type);
    assert.equal(a.sha256, b.sha256);
    assert.equal(
      a.sha256,
      createHash("sha256").update(a.bytes).digest("hex"),
      "the hash is of the stored bytes",
    );
  }
});

test("the document records the processor and its input", async () => {
  const { document } = await parse(HTML, "text/html");
  assert.deepEqual(document.processor, { name: PARSER_NAME, version: PARSER_VERSION });
  assert.deepEqual(document.input, {
    sha256: createHash("sha256").update(HTML).digest("hex"),
    mediaType: "text/html",
    byteSize: HTML.byteLength,
  });
  assert.equal(document.format, "alexandria.reader/1");
});

test("HTML: title, language, heading anchors, internal links and a table of contents from the headings", async () => {
  const { document } = await parse(HTML, "text/html");
  assert.equal(document.title, "Essai SYNTHETIC");
  assert.equal(document.language, "fr");
  assert.deepEqual(document.toc, [
    { anchor: "s1-1", label: "Livre", level: 1 },
    { anchor: "s1-2", label: "Chapitre 1", level: 2 },
    { anchor: "s1-4", label: "Chapitre 2", level: 2 },
  ]);
  assert.equal(
    document.sections[0]?.xhtml,
    '<h1 id="s1-1">Livre</h1><h2 id="s1-2">Chapitre 1</h2><p id="s1-3">Un <a href="#s1-4">renvoi</a>.</p><h2 id="s1-4">Chapitre 2</h2><p id="s1-5">Fin.</p>',
  );
});

test("plain text: a section per chapter heading, paragraphs at blank lines, line breaks kept", async () => {
  const { document } = await parse(TEXT, "text/plain");
  assert.deepEqual(
    document.sections.map((s) => [s.anchor, s.label, s.xhtml]),
    [
      ["s1", null, '<p id="s1-1">SYNTHETIC test text</p>'],
      [
        "s2",
        "CHAPTER I.",
        '<h2 id="s2-1">CHAPTER I.</h2><p id="s2-2">It was the first line\nand its second line.</p>',
      ],
      ["s3", "CHAPTER II", '<h2 id="s3-1">CHAPTER II</h2><p id="s3-2">Another  paragraph.</p>'],
    ],
  );
  assert.deepEqual(document.toc, [
    { anchor: "s2-1", label: "CHAPTER I.", level: 2 },
    { anchor: "s3-1", label: "CHAPTER II", level: 2 },
  ]);
});

test("plain text in UTF-16 and in Windows-1252 is decoded, and the assumption is noted", async () => {
  const utf16 = new Uint8Array([0xff, 0xfe, ...Buffer.from("Ünïcødé\n\nzwei", "utf16le")]);
  assert.match((await parse(utf16, "text/plain")).document.sections[0]?.xhtml ?? "", /Ünïcødé/);
  const cp1252 = new Uint8Array([0x93, 0x71, 0x94, 0x20, 0x80]); // “q” €
  const { document } = await parse(cp1252, "text/plain");
  assert.match(document.sections[0]?.xhtml ?? "", /“q” €/);
  assert.ok(document.notes.includes("not valid UTF-8; read as Windows-1252"));
});

test("EPUB 3: spine order, title and language from the package, the nav as table of contents, links across documents", async () => {
  const { document } = await parse(NAV_EPUB, "application/epub+zip");
  assert.equal(document.title, "SYNTHETIC nav book");
  assert.equal(document.language, "de");
  assert.deepEqual(document.toc, [
    { anchor: "s1", label: "Part one", level: 1 },
    { anchor: "s1-3", label: "Section A", level: 2 },
    { anchor: "s2", label: "Part two", level: 1 },
  ]);
  assert.deepEqual(
    document.sections.map((s) => s.label),
    ["Part one", "Part two"],
  );
  assert.match(document.sections[0]?.xhtml ?? "", /<a href="#s2-2">zwei<\/a>/);
  assert.match(document.sections[1]?.xhtml ?? "", /<p id="s2-2">Ziel.<\/p>/);
});

test("EPUB 2: the NCX as table of contents", async () => {
  const { document } = await parse(NCX_EPUB, "application/epub+zip");
  assert.deepEqual(document.toc, [
    { anchor: "s1", label: "One", level: 1 },
    { anchor: "s2-2", label: "Two, deeper", level: 2 },
  ]);
});

test("anchors depend on document order only: unchanged text keeps its anchors when attributes change", async () => {
  const a = await parse(enc('<p class="x">one</p><p>two</p>'), "text/html");
  const b = await parse(enc('<p style="color:red" data-x="1">one</p><p onclick="y()">two</p>'), "text/html");
  const sections = (d: ReaderDocument) => d.sections.map((s) => s.xhtml);
  assert.deepEqual(sections(a.document), sections(b.document));
});

// M04-T03 acceptance: a hostile corpus (scripts, event handlers, external resources, zip bombs, path
// traversal, oversize and malformed files) is sanitized or quarantined, and no output contains script
// or a reference that would fetch from outside. Every input is SYNTHETIC, written here; each runs
// through the real isolated parser process (runParser), not the in-process functions.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ReaderDocument } from "../../src/parser/document.ts";
import { LIMITS } from "../../src/parser/limits.ts";
import { type RunResult, runParser } from "../../src/processing/run-parser.ts";
import { assertSafe } from "./safety.ts";
import { buildEpub, buildZip, xhtml, type ZipFile } from "./zip-builder.ts";

const enc = (s: string) => new TextEncoder().encode(s);
const all = (doc: ReaderDocument) => doc.sections.map((s) => s.xhtml).join("\n");
const omitted = (doc: ReaderDocument, kind: string) => doc.omitted.find((o) => o.kind === kind)?.count ?? 0;

async function sanitized(bytes: Uint8Array, mediaType: string): Promise<ReaderDocument> {
  const r = await runParser(bytes, mediaType);
  assert.equal(r.status, "ok", JSON.stringify(r).slice(0, 300));
  const doc = (r as Extract<RunResult, { status: "ok" }>).document;
  assertSafe(doc);
  return doc;
}

async function quarantined(bytes: Uint8Array, mediaType: string, reason: string, detail?: RegExp) {
  const r = await runParser(bytes, mediaType);
  assert.equal(r.status, "quarantined", JSON.stringify(r).slice(0, 300));
  const q = r as Extract<RunResult, { status: "quarantined" }>;
  assert.equal(q.reason, reason, q.detail);
  if (detail) assert.match(q.detail, detail);
}

describe("hostile HTML is sanitized", () => {
  // [label, input, escaped text that may remain]: no script element survives; "alert(1)" survives only
  // where a browser would also show it as text, and then escaped.
  const SCRIPTS: Array<[string, string, RegExp?]> = [
    ["script element", "<p>a<script>alert(1)</script>b</p>"],
    ["upper-case script with src", "<p>a<SCRIPT SRC=//evil.example/x.js></SCRIPT>b</p>"],
    ["split tag", "<p><scr<script>ipt>alert(1)</script></p>", /ipt&gt;alert\(1\)/],
    ["script with odd attributes", '<p><script/xss src="//evil.example"></script>ok</p>'],
    ["unclosed script at the end", "<p>before</p><script>alert(1)"],
    [
      "script inside svg",
      "<p>x</p><svg><script>alert(1)</script><a xlink:href='javascript:alert(1)'>y</a></svg>",
    ],
    ["math", "<math><mtext><script>alert(1)</script></mtext></math><p>z</p>"],
    ["script in a template", "<template><script>alert(1)</script></template><p>t</p>"],
    [
      "script in a comment and CDATA",
      "<!--<script>alert(1)</script>--><![CDATA[<script>alert(2)</script>]]><p>c</p>",
    ],
    ["noscript fallback", "<noscript><img src=x onerror=alert(1)><p>no js</p></noscript>"],
    [
      "markup inside an attribute",
      '<p title="</p><script>alert(1)</script>">quoted</p>',
      /title="&lt;\/p&gt;&lt;script&gt;alert\(1\)&lt;\/script&gt;"/,
    ],
    [
      "a quote that would end the attribute",
      `<p title='x" onmouseover="alert(1)'>q</p>`,
      /<p id="s1-1" title="x&quot; onmouseover=&quot;alert\(1\)">q<\/p>/,
    ],
  ];
  for (const [label, html, remnant] of SCRIPTS)
    test(label, async () => {
      const doc = await sanitized(enc(html), "text/html");
      assert.doesNotMatch(all(doc), /<script/i);
      if (remnant) assert.match(all(doc), remnant);
      else assert.doesNotMatch(all(doc), /alert\(1\)/);
    });

  test("event handlers, styles and javascript:, data:, vbscript: and protocol-relative links", async () => {
    const doc = await sanitized(
      enc(`<body onload="steal()"><p onclick="x()" onmouseover='y()' style="background:url(http://evil.example/)">e</p>
      <a href="javascript:alert(1)">1</a><a href=" JaVaScRiPt:alert(1)">2</a><a href="jav&#x09;ascript:alert(1)">3</a>
      <a href="java\nscript:alert(1)">4</a><a href="data:text/html;base64,PHNjcmlwdD4=">5</a><a href="vbscript:msgbox(1)">6</a>
      <a href="//evil.example/x">7</a><a href="https://example.org/ok?a=1&amp;b=2">8</a><a href="#nowhere">9</a></body>`),
      "text/html",
    );
    const x = all(doc);
    assert.doesNotMatch(x, /on[a-z]+=|style=|javascript|vbscript|data:|evil/i);
    assert.equal(omitted(doc, "event handler attribute"), 3);
    assert.equal(omitted(doc, "style attribute"), 1);
    assert.equal(omitted(doc, "link to an unsupported target"), 7);
    assert.match(
      x,
      /<a href="https:\/\/example.org\/ok\?a=1&amp;b=2" rel="nofollow noopener noreferrer">8<\/a>/,
    );
    // A fragment that names nothing in the document points at its section.
    assert.match(x, /<a href="#s1">9<\/a>/);
  });

  test("external resources: images, stylesheets, frames, objects, media, forms, base and refresh", async () => {
    const doc = await sanitized(
      enc(`<head><link rel="stylesheet" href="http://evil.example/s.css"><base href="http://evil.example/">
      <meta http-equiv="refresh" content="0;url=http://evil.example/"><style>@import url(http://evil.example/i.css);</style></head>
      <body background="http://evil.example/b.png"><p>text <img src="http://evil.example/p.png" srcset="http://evil.example/2x.png 2x" alt="a lamp"></p>
      <iframe src="http://evil.example/f" srcdoc="<script>alert(1)</script>"></iframe><object data="http://evil.example/o"></object>
      <embed src="http://evil.example/e"><video poster="http://evil.example/v.png"><source src="http://evil.example/v.mp4"></video>
      <audio src="http://evil.example/a.mp3"></audio><form action="http://evil.example/post"><input name=q formaction="http://evil.example/">
      <button>send</button></form><p>after</p></body>`),
      "text/html",
    );
    const x = all(doc);
    assert.doesNotMatch(x, /evil|src=|srcset|poster|action|<img|<link|<base|<meta|<form|<input/i);
    assert.match(x, /\[Image: a lamp\]/);
    assert.match(x, /<p id="s1-\d+">after<\/p>/);
    for (const kind of [
      "image",
      "iframe element",
      "object element",
      "video element",
      "audio element",
      "style element",
      "linked resource",
    ])
      assert.ok(omitted(doc, kind) >= 1, kind);
  });

  test("a DOCTYPE's entity declarations are never expanded (billion laughs)", async () => {
    const decls = Array.from(
      { length: 9 },
      (_, i) => `<!ENTITY lol${i + 1} "${`&lol${i};`.repeat(10)}">`,
    ).join("");
    const doc = await sanitized(
      enc(
        `<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY lol0 "lol">${decls}]><html><body><p>&lol9;</p></body></html>`,
      ),
      "application/xhtml+xml",
    );
    assert.match(all(doc), /<p id="s1-1">&amp;lol9;<\/p>/);
  });

  test("malformed markup: stray and unclosed tags, broken attributes, unterminated comment", async () => {
    const doc = await sanitized(
      enc(
        `</div></p><p>one<li>two<td>three</table><b><i>four</b></i><<>><a href="x>five<p a=1 b='2 c="3>six<!-- never closed <script>`,
      ),
      "text/html",
    );
    assert.match(all(doc), /one/);
  });

  test("control characters, lone surrogates and invalid UTF-8 never reach the output", async () => {
    const doc = await sanitized(enc("<p>a\u0001b&#xD800;c&#0;d&#x110000;e\uFFFEf</p>"), "text/html");
    assert.match(all(doc), /a\uFFFDb\uFFFDc\uFFFDd\uFFFDe\uFFFDf/);
    const latin = await sanitized(
      new Uint8Array([0x3c, 0x70, 0x3e, 0x63, 0x61, 0x66, 0xe9, 0x3c, 0x2f, 0x70, 0x3e]),
      "text/html",
    );
    assert.match(all(latin), /café/);
    assert.ok(latin.notes.some((n) => /not valid UTF-8/.test(n)));
  });

  test("deep nesting is flattened, not a crash", async () => {
    const doc = await sanitized(enc(`${"<div><b>".repeat(50_000)}deep text`), "text/html");
    assert.match(all(doc), /deep text/);
    assert.ok(omitted(doc, "element nested too deeply (unwrapped)") > 0);
  });

  test("pathological markup is parsed in linear time", async () => {
    const started = Date.now();
    await sanitized(enc(`<p>${"<a ".repeat(300_000)}${'<b x="'.repeat(100_000)}`), "text/html");
    await sanitized(enc(`${"<!--".repeat(200_000)}${"&amp".repeat(200_000)}`), "text/html");
    assert.ok(Date.now() - started < 20_000, `took ${Date.now() - started} ms`);
  });
});

describe("hostile or unusable inputs are quarantined", () => {
  test("more elements than the limit", () =>
    quarantined(enc("<p>x".repeat(LIMITS.elements + 1)), "text/html", "too_many_elements"));
  test("an input over the size limit", () =>
    quarantined(new Uint8Array(LIMITS.inputBytes + 1).fill(0x61), "text/plain", "too_large"));
  test("an empty input", () => quarantined(new Uint8Array(0), "text/plain", "empty"));
  test("binary bytes declared as text", () =>
    quarantined(new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 0, 1, 2]), "text/plain", "binary_content"));
  test("a media type the parser does not read", () =>
    quarantined(enc("%PDF-1.7"), "application/pdf", "unsupported_media_type"));
  test("an EPUB that is not a ZIP archive", () =>
    quarantined(enc("<html></html>"), "application/epub+zip", "epub_invalid"));
});

describe("hostile EPUB archives", () => {
  const ok = (body: string) => buildEpub({ chapters: [["c0.xhtml", xhtml(body)]] });
  const base = (extra: ZipFile[]): ZipFile[] => [
    { name: "mimetype", data: "application/epub+zip", method: 0 },
    ...extra,
  ];
  const epub = "application/epub+zip";

  test("a well-formed EPUB parses (control case)", async () => {
    const doc = await sanitized(ok("<h1>Chapter</h1><p>Body</p>"), epub);
    assert.equal(doc.title, "SYNTHETIC test book");
  });
  test("a high compression ratio (zip bomb)", () =>
    quarantined(
      buildEpub({ chapters: [["c0.xhtml", xhtml(`<p>${"a".repeat(8 * 1024 * 1024)}</p>`)]] }),
      epub,
      "zip_bomb",
      /compression ratio/,
    ));
  test("an entry that inflates past its declared size", () =>
    quarantined(
      buildZip(base([{ name: "META-INF/container.xml", data: "x".repeat(10_000), declaredSize: 100 }])),
      epub,
      "zip_bomb",
      /beyond its declared size/,
    ));
  test("entries that share one compressed stream (overlap)", () =>
    quarantined(
      buildZip(
        base([
          { name: "a.xhtml", data: "<p>a</p>" },
          { name: "b.xhtml", data: "", sameDataAs: "a.xhtml" },
        ]),
      ),
      epub,
      "zip_bomb",
      /overlap/,
    ));
  test("more entries than the limit", () =>
    quarantined(
      buildZip(
        Array.from({ length: LIMITS.zip.entries + 1 }, (_, i) => ({
          name: `f${i}`,
          data: "x",
          method: 0 as const,
        })),
      ),
      epub,
      "zip_bomb",
      /entries/,
    ));
  for (const name of [
    "../evil.xhtml",
    "OEBPS/../../evil.xhtml",
    "/etc/passwd",
    "C:/evil.xhtml",
    "OEBPS\\evil.xhtml",
    "OEBPS/./c.xhtml",
  ])
    test(`a path-traversal entry name: ${name}`, () =>
      quarantined(buildZip(base([{ name, data: "<p>x</p>" }])), epub, "zip_path"));
  test("two entries with one name", () =>
    quarantined(
      buildZip(
        base([
          { name: "a", data: "1" },
          { name: "a", data: "2" },
        ]),
      ),
      epub,
      "zip_path",
      /duplicate/,
    ));
  test("a package document outside the archive", () =>
    quarantined(
      buildEpub({ chapters: [["c0.xhtml", xhtml("<p>x</p>")]], containerPath: "../content.opf" }),
      epub,
      "epub_invalid",
    ));
  test("manifest items outside the archive are not followed; the rest is read", async () => {
    const doc = await sanitized(
      buildEpub({
        chapters: [
          ["c0.xhtml", xhtml('<p>inside</p><a href="../../../etc/passwd">p</a><a href="/etc/passwd">q</a>')],
        ],
        extraItems: '<item id="out" href="../../../outside.xhtml" media-type="application/xhtml+xml"/>',
      }),
      epub,
    );
    assert.match(all(doc), /inside/);
    assert.equal(omitted(doc, "manifest item outside the archive"), 1);
    assert.equal(omitted(doc, "link to an unsupported target"), 2);
  });
  test("ZIP64, encrypted entries and unknown compression are refused", async () => {
    await quarantined(
      buildZip(base([{ name: "a", data: "x" }]), { zip64: true }),
      epub,
      "zip_unsupported",
      /ZIP64/,
    );
    await quarantined(
      buildZip(base([{ name: "a", data: "x", flags: 0x801 }])),
      epub,
      "zip_unsupported",
      /encrypted/,
    );
    await quarantined(
      buildZip(base([{ name: "META-INF/container.xml", data: "x", methodField: 12 }])),
      epub,
      "zip_unsupported",
      /compression method 12/,
    );
  });
  test("a CRC-32 mismatch and a truncated archive are refused", async () => {
    await quarantined(
      buildZip(base([{ name: "META-INF/container.xml", data: "<container/>", crc: 1 }])),
      epub,
      "zip_invalid",
      /CRC-32/,
    );
    const whole = ok("<p>x</p>");
    await quarantined(whole.subarray(0, whole.length - 30), epub, "zip_invalid");
  });
  test("hostile content inside an EPUB is sanitized like HTML", async () => {
    const doc = await sanitized(
      buildEpub({
        chapters: [
          [
            "c0.xhtml",
            xhtml(
              `<h1 onclick="x()">One</h1><script>alert(1)</script><p style="color:red">a <a href="c1.xhtml#n1">to note</a>
               <a href="http://example.org/">out</a><img src="http://evil.example/i.png" alt="plate"/></p>
               <svg xmlns="http://www.w3.org/2000/svg"><image href="http://evil.example/s.png"/></svg><iframe src="http://evil.example/"/>`,
              '<link rel="stylesheet" href="http://evil.example/s.css"/><script src="x.js"/>',
            ),
          ],
          ["c1.xhtml", xhtml('<h1>Two</h1><p id="n1">the note</p>')],
        ],
      }),
      epub,
    );
    const x = all(doc);
    assert.doesNotMatch(x, /evil|<script|onclick|style=/);
    assert.match(doc.sections[0]?.xhtml ?? "", /<a href="#s2-2">to note<\/a>/);
    assert.match(doc.sections[1]?.xhtml ?? "", /<p id="s2-2">the note<\/p>/);
  });
  test("an entity bomb in the package document is not expanded", async () => {
    const bomb = `<!DOCTYPE p [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;"><!ENTITY c "&b;&b;&b;&b;&b;&b;&b;&b;&b;&b;">]>`;
    const book = buildZip([
      { name: "mimetype", data: "application/epub+zip", method: 0 },
      {
        name: "META-INF/container.xml",
        data: '<container><rootfiles><rootfile full-path="p.opf"/></rootfiles></container>',
      },
      {
        name: "p.opf",
        data: `<?xml version="1.0"?>${bomb}<package><metadata><dc:title>&c;</dc:title></metadata><manifest><item id="c" href="c.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c"/></spine></package>`,
      },
      { name: "c.xhtml", data: xhtml("<p>x</p>") },
    ]);
    const doc = await sanitized(book, epub);
    assert.equal(doc.title, "&c;");
  });
});

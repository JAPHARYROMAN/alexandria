// Plain text and HTML readers of the isolated parser (M04-T03, ADR-010), and the character decoding
// they share. Decoding never guesses silently: what was assumed is written into the output's notes.
// This module runs inside the parser process: it imports nothing outside this directory.
import {
  assemble,
  buildTree,
  classifyHref,
  type Element,
  type Omissions,
  type ReaderDocument,
} from "./document.ts";
import { LIMITS, QuarantineError } from "./limits.ts";
import { tokenize } from "./markup.ts";

const WINDOWS_1252 = new Set([
  "windows-1252",
  "cp1252",
  "iso-8859-1",
  "iso8859-1",
  "latin1",
  "latin-1",
  "us-ascii",
  "ascii",
]);

/** Decodes bytes to text with newlines normalized to \n. `declared` is a charset the file names. */
export function decodeText(bytes: Uint8Array, declared: string | null, notes: string[]): string {
  let text: string;
  if (bytes[0] === 0xff && bytes[1] === 0xfe) text = new TextDecoder("utf-16le").decode(bytes.subarray(2));
  else if (bytes[0] === 0xfe && bytes[1] === 0xff)
    text = new TextDecoder("utf-16be").decode(bytes.subarray(2));
  else {
    if (bytes.indexOf(0) !== -1)
      throw new QuarantineError(
        "binary_content",
        "a NUL byte in a text format without a UTF-16 byte order mark",
      );
    const charset = declared?.toLowerCase() ?? null;
    if (charset && WINDOWS_1252.has(charset)) {
      text = new TextDecoder("windows-1252").decode(bytes);
      notes.push(`read as Windows-1252 (the file declares ${charset})`);
    } else {
      if (charset && charset !== "utf-8" && charset !== "utf8")
        notes.push(
          `the file declares charset ${charset.slice(0, 40)}, which is not supported; read as UTF-8`,
        );
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      } catch {
        text = new TextDecoder("windows-1252").decode(bytes);
        notes.push("not valid UTF-8; read as Windows-1252");
      }
    }
  }
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  return text.replace(/\r\n?/g, "\n");
}

/** The charset an HTML file declares in its first 1,024 bytes, if any. */
export function sniffCharset(bytes: Uint8Array): string | null {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 1024));
  return /<meta[^>]+charset\s*=\s*["']?\s*([A-Za-z0-9_-]{1,40})/i.exec(head)?.[1] ?? null;
}

const HEADING =
  /^(chapter|book|part|volume|act|scene|canto|letter|preface|introduction|prologue|epilogue|appendix|contents)\b[\s.:]*([0-9]+|[ivxlcdm]+)?\b[^\n]{0,60}$/i;

/**
 * Plain text: paragraphs are separated by blank lines; a one-line paragraph that names a chapter,
 * book, part and so on is a heading and starts a new section. Line breaks inside a paragraph are
 * kept as newlines (the reader decides whether to reflow them).
 */
export function parseText(
  bytes: Uint8Array,
  input: ReaderDocument["input"],
  omitted: Omissions,
  notes: string[],
): ReaderDocument {
  const text = decodeText(bytes, null, notes);
  const newRoot = (): Element => ({
    src: "#root",
    name: "#root",
    attrs: [],
    origId: null,
    link: null,
    children: [],
  });
  const roots: Element[] = [newRoot()];
  let elements = 0;
  const add = (name: string, content: string) => {
    if (++elements > LIMITS.elements)
      throw new QuarantineError("too_many_elements", `more than ${LIMITS.elements} elements`);
    (roots[roots.length - 1] as Element).children.push({
      src: name,
      name,
      attrs: [],
      origId: null,
      link: null,
      children: [content],
    });
  };
  for (const block of text.split(/\n[ \t]*\n/)) {
    const lines = block.split("\n").map((l) => l.replace(/[ \t]+$/, ""));
    while (lines.length > 0 && lines[0] === "") lines.shift();
    while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
    if (lines.length === 0) continue;
    const only = lines.length === 1 ? (lines[0] as string).trim() : null;
    if (only !== null && HEADING.test(only)) {
      if ((roots[roots.length - 1] as Element).children.length > 0) roots.push(newRoot());
      add("h2", only);
    } else add("p", lines.join("\n"));
  }
  notes.push("plain text: paragraphs split at blank lines; headings recognised by their first word");
  return assemble(
    input,
    { title: null, language: null },
    roots.map((root) => ({ doc: "", root, label: null })),
    null,
    omitted,
    notes,
  );
}

/** HTML or XHTML: one section; links to other files cannot be followed and are dropped. */
export function parseHtml(
  bytes: Uint8Array,
  input: ReaderDocument["input"],
  omitted: Omissions,
  notes: string[],
): ReaderDocument {
  const text = decodeText(bytes, sniffCharset(bytes), notes);
  const tree = buildTree(tokenize(text, "html"), {
    resolveHref: (href) => classifyHref(href, "", () => null),
    omitted,
    budget: { elements: 0 },
  });
  return assemble(
    input,
    { title: tree.title, language: tree.language },
    [{ doc: "", root: tree.root, label: null }],
    null,
    omitted,
    notes,
  );
}

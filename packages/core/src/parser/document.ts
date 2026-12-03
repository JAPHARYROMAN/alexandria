// The safe reader representation (M04-T03, ADR-010). Markup tokens are built into a tree that keeps
// only allowlisted text-structure elements and attributes, then serialized as well-formed XHTML
// fragments, one per section, with stable anchors and a table of contents.
//
// Safety comes from construction, not filtering: the output is written from the tree, every text and
// attribute value is escaped, and nothing outside the allowlists can appear. In particular the output
// never contains script, style, event handlers, forms, embedded content, or any attribute that makes
// a browser fetch something (src, srcset, poster, data, background, style). The one kind of
// reference kept is a link: to an anchor inside the document, or to an absolute http(s) address,
// which a browser only follows when the reader chooses to (rel="nofollow noopener noreferrer").
//
// Anchors are derived from document order alone: section n is "s<n>", and its k-th anchored element
// is "s<n>-<k>". The same input and parser version always give the same anchors and the same bytes.
// This module runs inside the parser process: it imports nothing outside this directory.
import { LIMITS, PARSER_NAME, PARSER_VERSION, QuarantineError } from "./limits.ts";
import type { StartTag, Token } from "./markup.ts";

export type Link =
  | { kind: "external"; url: string }
  | { kind: "internal"; doc: string; fragment: string | null };

export interface Element {
  /** The source element name, matched by end tags. */
  src: string;
  /** The output element name. */
  name: string;
  attrs: Array<[string, string]>;
  origId: string | null;
  link: Link | null;
  children: Array<Element | string>;
  anchor?: string;
}

/** Counts of what the safe representation leaves out, reported with the output (AX-030.03). */
export class Omissions {
  readonly #counts = new Map<string, number>();
  add(kind: string, n = 1): void {
    this.#counts.set(kind, (this.#counts.get(kind) ?? 0) + n);
  }
  toArray(): Array<{ kind: string; count: number }> {
    return [...this.#counts]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([kind, count]) => ({ kind, count }));
  }
}

export interface BuildContext {
  /** Resolves an href of this document; null when it points nowhere this output can follow. */
  resolveHref(href: string): Link | null;
  omitted: Omissions;
  budget: { elements: number };
}

const KEEP = new Set([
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
const RENAME: Readonly<Record<string, string>> = {
  section: "div",
  article: "div",
  aside: "div",
  header: "div",
  footer: "div",
  nav: "div",
  main: "div",
  center: "div",
  hgroup: "div",
  address: "div",
  strike: "s",
  tt: "code",
  big: "span",
  font: "span",
  time: "span",
  acronym: "abbr",
  listing: "pre",
  xmp: "pre",
  plaintext: "pre",
};
/** HTML void elements: never hold content, so never wait for an end tag. */
const VOID_IN = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
  "keygen",
  "image",
]);
const VOID_OUT = new Set(["br", "hr"]);
/** Dropped with everything inside them. */
const DROP_CONTENT = new Set([
  "script",
  "style",
  "template",
  "iframe",
  "frame",
  "frameset",
  "object",
  "applet",
  "svg",
  "math",
  "select",
  "textarea",
  "audio",
  "video",
  "canvas",
  "map",
  "noembed",
  "noframes",
  "datalist",
]);
const INLINE = new Set([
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
  "br",
]);
/** Elements that get an anchor of their own (citable blocks). */
const ANCHORED = new Set([
  "p",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "blockquote",
  "li",
  "dt",
  "dd",
  "pre",
  "table",
  "figure",
]);
/** Attributes that make a browser fetch or run something: counted when dropped. */
const FETCHING = new Set([
  "src",
  "srcset",
  "poster",
  "data",
  "background",
  "action",
  "formaction",
  "xlink:href",
  "codebase",
  "manifest",
  "ping",
  "lowsrc",
  "dynsrc",
]);
const LANGUAGE = /^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8}){0,8}$/;
const ATTRIBUTE_ORDER = ["lang", "dir", "title", "colspan", "rowspan", "scope", "start", "type", "reversed"];

export function validLanguage(v: string | null | undefined): string | null {
  const t = v?.trim() ?? "";
  return LANGUAGE.test(t) ? t : null;
}

export function collapse(s: string, max = 300): string {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

/** Classifies an href: a fragment of this document, a relative path, or an absolute http(s) link. */
export function classifyHref(
  raw: string,
  doc: string,
  resolvePath: (path: string) => string | null,
): Link | null {
  const v = raw.trim();
  if (!v) return null;
  const fragment = (f: string) => {
    try {
      return decodeURIComponent(f) || null;
    } catch {
      return f || null;
    }
  };
  if (v.startsWith("#")) return { kind: "internal", doc, fragment: fragment(v.slice(1)) };
  // Browsers ignore tabs, newlines and controls inside a scheme ("java\nscript:"), so test without them.
  // biome-ignore lint/suspicious/noControlCharactersInRegex: controls are what browsers ignore in a scheme
  const bare = v.replace(/[\u0000-\u0020]/g, "");
  if (/^[a-z][a-z0-9+.-]*:/i.test(bare) || bare.startsWith("//")) {
    if (!/^https?:\/\/[^\s"'<>`\\]{1,2000}$/i.test(v)) return null;
    try {
      const url = new URL(v);
      return (url.protocol === "http:" || url.protocol === "https:") && url.hostname
        ? { kind: "external", url: url.href }
        : null;
    } catch {
      return null;
    }
  }
  const hash = v.indexOf("#");
  const path = hash === -1 ? v : v.slice(0, hash);
  const target = path === "" ? doc : resolvePath(path);
  if (!target) return null;
  return { kind: "internal", doc: target, fragment: hash === -1 ? null : fragment(v.slice(hash + 1)) };
}

function cleanAttributes(tag: StartTag, out: string, ctx: BuildContext) {
  const kept: Record<string, string> = {};
  let origId: string | null = null;
  let link: Link | null = null;
  for (const [k, v] of tag.attrs) {
    if (k === "id" || k === "xml:id") {
      if (v && v.length <= 200 && origId === null) origId = v;
    } else if (k === "lang" || k === "xml:lang") {
      const lang = validLanguage(v);
      if (lang && !kept.lang) kept.lang = lang;
    } else if (k === "dir") {
      if (v === "ltr" || v === "rtl" || v === "auto") kept.dir = v;
    } else if (k === "title") {
      const t = collapse(v, 1000);
      if (t) kept.title = t;
    } else if (k === "href" && out === "a") {
      link = ctx.resolveHref(v);
      if (!link && v.trim()) ctx.omitted.add("link to an unsupported target");
    } else if ((k === "colspan" || k === "rowspan") && (out === "td" || out === "th")) {
      if (/^\d{1,4}$/.test(v) && Number(v) >= 1 && Number(v) <= 1000) kept[k] = String(Number(v));
    } else if (k === "scope" && out === "th") {
      if (/^(row|col|rowgroup|colgroup)$/.test(v)) kept.scope = v;
    } else if (k === "start" && out === "ol") {
      if (/^-?\d{1,9}$/.test(v)) kept.start = String(Number(v));
    } else if (k === "type" && out === "ol") {
      if (/^[1aAiI]$/.test(v)) kept.type = v;
    } else if (k === "reversed" && out === "ol") {
      kept.reversed = "reversed";
    } else countDropped(k, ctx);
  }
  const attrs: Array<[string, string]> = [];
  for (const name of ATTRIBUTE_ORDER) if (kept[name] !== undefined) attrs.push([name, kept[name] as string]);
  return { attrs, origId, link };
}

function countDropped(attribute: string, ctx: BuildContext): void {
  if (attribute.startsWith("on")) ctx.omitted.add("event handler attribute");
  else if (attribute === "style") ctx.omitted.add("style attribute");
  else if (FETCHING.has(attribute) || attribute === "href") ctx.omitted.add("resource reference attribute");
}

export interface BuiltTree {
  root: Element;
  title: string | null;
  language: string | null;
}

/** Builds the safe tree of one document. Throws QuarantineError when the element budget is spent. */
export function buildTree(tokens: Iterable<Token>, ctx: BuildContext): BuiltTree {
  const root: Element = { src: "#root", name: "#root", attrs: [], origId: null, link: null, children: [] };
  const stack: Element[] = [root];
  let skip: { name: string; depth: number } | null = null;
  let titleText: string | null = null;
  let title: string | null = null;
  let language: string | null = null;

  const top = () => stack[stack.length - 1] as Element;
  const appendText = (text: string) => {
    if (!text) return;
    const children = top().children;
    const last = children[children.length - 1];
    if (typeof last === "string") children[children.length - 1] = last + text;
    else children.push(text);
  };
  /** Closes an open element of one of `names`, searching down to (not past) a boundary. */
  const closeOpen = (
    names: readonly string[],
    stopAtNonInline: boolean,
    boundaries: readonly string[] = [],
  ) => {
    for (let k = stack.length - 1; k > 0; k--) {
      const e = stack[k] as Element;
      if (names.includes(e.name)) {
        stack.length = k;
        return;
      }
      if (boundaries.includes(e.name) || (stopAtNonInline && !INLINE.has(e.name))) return;
    }
  };

  for (const tok of tokens) {
    if (skip) {
      if (tok.type === "start" && tok.name === skip.name && !tok.selfClosing) skip.depth++;
      else if (tok.type === "end" && tok.name === skip.name && --skip.depth === 0) skip = null;
      continue;
    }
    if (titleText !== null) {
      if (tok.type === "text") titleText += tok.text;
      else if (tok.type === "end" && tok.name === "title") {
        title ??= collapse(titleText) || null;
        titleText = null;
      }
      continue;
    }
    if (tok.type === "text") {
      appendText(tok.text);
      continue;
    }
    if (tok.type === "end") {
      for (let k = stack.length - 1; k > 0; k--)
        if ((stack[k] as Element).src === tok.name) {
          stack.length = k;
          break;
        }
      continue;
    }
    const name = tok.name;
    if (name === "title") {
      if (!tok.selfClosing) titleText = "";
      continue;
    }
    if (name === "html") {
      for (const [k, v] of tok.attrs) if (k === "lang" || k === "xml:lang") language ??= validLanguage(v);
      continue;
    }
    if (name === "img" || name === "image") {
      const alt = collapse(tok.attrs.find(([k]) => k === "alt")?.[1] ?? "", 1000);
      if (alt) appendText(`[Image: ${alt}]`);
      ctx.omitted.add("image");
      continue;
    }
    if (DROP_CONTENT.has(name)) {
      ctx.omitted.add(`${name} element`);
      if (!tok.selfClosing && !VOID_IN.has(name)) skip = { name, depth: 1 };
      continue;
    }
    if (VOID_IN.has(name) && !VOID_OUT.has(name)) {
      if (name === "link") ctx.omitted.add("linked resource");
      else if (name !== "wbr" && name !== "meta" && name !== "col") ctx.omitted.add(`${name} element`);
      for (const [k] of tok.attrs) countDropped(k, ctx);
      continue;
    }
    const out = RENAME[name] ?? (KEEP.has(name) ? name : null);
    if (!out || stack.length > LIMITS.depth) {
      // Unwrapped: the tag goes, its contents stay.
      for (const [k] of tok.attrs) countDropped(k, ctx);
      if (out) ctx.omitted.add("element nested too deeply (unwrapped)");
      continue;
    }
    if (!INLINE.has(out)) closeOpen(["p"], true);
    if (out === "li") closeOpen(["li"], false, ["ul", "ol"]);
    else if (out === "dt" || out === "dd") closeOpen(["dt", "dd"], false, ["dl"]);
    else if (out === "td" || out === "th") closeOpen(["td", "th"], false, ["tr", "table"]);
    else if (out === "tr") closeOpen(["tr"], false, ["table"]);
    if (++ctx.budget.elements > LIMITS.elements)
      throw new QuarantineError("too_many_elements", `more than ${LIMITS.elements} elements`);
    const { attrs, origId, link } = cleanAttributes(tok, out, ctx);
    const e: Element = { src: name, name: out, attrs, origId, link, children: [] };
    top().children.push(e);
    if (!VOID_OUT.has(out) && !tok.selfClosing) stack.push(e);
  }
  if (titleText !== null) title ??= collapse(titleText) || null;
  return { root, title, language };
}

// ───────────────────────────── Output ─────────────────────────────

// biome-ignore lint/suspicious/noControlCharactersInRegex: these are the characters XML forbids
const INVALID_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;
export function escapeText(s: string): string {
  return s
    .toWellFormed()
    .replace(INVALID_XML, "\uFFFD")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
const escapeAttribute = (s: string) => escapeText(s).replace(/"/g, "&quot;");

function textOf(e: Element): string {
  let s = "";
  const walk = (x: Element) => {
    for (const c of x.children) {
      if (typeof c === "string") s += c;
      else walk(c);
    }
  };
  walk(e);
  return s;
}

export interface SourcePart {
  /** The document this part came from (a path in the archive, or "" for a single file). */
  doc: string;
  root: Element;
  label: string | null;
}
export interface TocTarget {
  doc: string;
  fragment: string | null;
  label: string;
  level: number;
}
export interface ReaderDocument {
  format: "alexandria.reader/1";
  processor: { name: string; version: string };
  input: { sha256: string; mediaType: string; byteSize: number };
  title: string | null;
  language: string | null;
  toc: Array<{ anchor: string; label: string; level: number }>;
  sections: Array<{ anchor: string; label: string | null; xhtml: string }>;
  omitted: Array<{ kind: string; count: number }>;
  notes: string[];
}

/** Assigns anchors in document order and serializes every part; resolves links and the TOC. */
export function assemble(
  input: ReaderDocument["input"],
  meta: { title: string | null; language: string | null },
  parts: SourcePart[],
  tocTargets: TocTarget[] | null,
  omitted: Omissions,
  notes: string[],
): ReaderDocument {
  if (parts.length > LIMITS.sections)
    throw new QuarantineError("too_many_sections", `more than ${LIMITS.sections} sections`);
  const ids = new Map<string, string>();
  const docAnchor = new Map<string, string>();
  parts.forEach((part, index) => {
    const section = `s${index + 1}`;
    if (!docAnchor.has(part.doc)) docAnchor.set(part.doc, section);
    let k = 0;
    const walk = (e: Element) => {
      for (const c of e.children) {
        if (typeof c === "string") continue;
        if (ANCHORED.has(c.name) || c.origId !== null) {
          c.anchor = `${section}-${++k}`;
          const key = `${part.doc}#${c.origId}`;
          if (c.origId !== null && !ids.has(key)) ids.set(key, c.anchor);
        }
        walk(c);
      }
    };
    walk(part.root);
  });
  const target = (doc: string, fragment: string | null): string | null =>
    (fragment !== null ? ids.get(`${doc}#${fragment}`) : undefined) ?? docAnchor.get(doc) ?? null;

  const headings: Array<{ anchor: string; label: string; level: number }> = [];
  const sections = parts.map((part, index) => {
    const out: string[] = [];
    let firstHeading: string | null = null;
    const write = (e: Element) => {
      const attrs: Array<[string, string]> = [];
      if (e.anchor) attrs.push(["id", e.anchor]);
      attrs.push(...e.attrs);
      if (e.name === "a" && e.link) {
        if (e.link.kind === "external")
          attrs.push(["href", e.link.url], ["rel", "nofollow noopener noreferrer"]);
        else {
          const t = target(e.link.doc, e.link.fragment);
          if (t) attrs.push(["href", `#${t}`]);
          else omitted.add("link to a missing target");
        }
      }
      out.push(`<${e.name}`);
      for (const [k, v] of attrs) out.push(` ${k}="${escapeAttribute(v)}"`);
      if (VOID_OUT.has(e.name)) {
        out.push("/>");
        return;
      }
      out.push(">");
      if (/^h[1-6]$/.test(e.name) && e.anchor) {
        const label = collapse(textOf(e));
        if (label) {
          headings.push({ anchor: e.anchor, label, level: Number(e.name[1]) });
          firstHeading ??= label;
        }
      }
      for (const c of e.children) typeof c === "string" ? out.push(escapeText(c)) : write(c);
      out.push(`</${e.name}>`);
    };
    for (const c of part.root.children) typeof c === "string" ? out.push(escapeText(c)) : write(c);
    return { anchor: `s${index + 1}`, label: part.label ?? firstHeading, xhtml: out.join("") };
  });

  let toc: ReaderDocument["toc"] = [];
  if (tocTargets)
    for (const t of tocTargets) {
      const anchor = target(t.doc, t.fragment);
      const label = collapse(t.label);
      if (anchor && label) toc.push({ anchor, label, level: Math.min(6, Math.max(1, t.level)) });
    }
  if (toc.length === 0) toc = headings;
  if (toc.length > LIMITS.tocEntries) {
    notes.push(`table of contents cut to its first ${LIMITS.tocEntries} entries`);
    toc = toc.slice(0, LIMITS.tocEntries);
  }
  return {
    format: "alexandria.reader/1",
    processor: { name: PARSER_NAME, version: PARSER_VERSION },
    input,
    title: meta.title,
    language: meta.language,
    toc,
    sections,
    omitted: omitted.toArray(),
    notes,
  };
}

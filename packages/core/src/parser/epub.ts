// EPUB reader of the isolated parser (M04-T03, ADR-010): META-INF/container.xml names the package
// document; its spine lists the content documents in reading order, each of which becomes one
// section; the table of contents comes from the EPUB 3 navigation document or the EPUB 2 NCX, and
// otherwise from the headings. Paths are resolved inside the archive only: a reference that leaves it
// (absolute, "..", or with a scheme) is never followed. Links between content documents are kept as
// links to anchors; links to anything else (images, stylesheets, other files) are dropped.
// This module runs inside the parser process: it imports nothing outside this directory.
import {
  assemble,
  buildTree,
  classifyHref,
  collapse,
  type Omissions,
  type ReaderDocument,
  type SourcePart,
  type TocTarget,
  validLanguage,
} from "./document.ts";
import { decodeText } from "./formats.ts";
import { QuarantineError } from "./limits.ts";
import { type StartTag, tokenize } from "./markup.ts";
import { readZip, type ZipArchive } from "./zip.ts";

const local = (name: string) => name.slice(name.lastIndexOf(":") + 1);
const attr = (tag: StartTag, name: string) =>
  tag.attrs.find(([k]) => k === name || local(k) === name)?.[1] ?? null;
const dirname = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
const CONTENT_TYPES = new Set(["application/xhtml+xml", "text/html"]);

/** Resolves `href` against a directory inside the archive; null if it would leave the archive. */
export function resolveInArchive(baseDir: string, href: string): string | null {
  let path: string;
  try {
    path = decodeURIComponent((href.split("#")[0] as string).split("?")[0] as string);
  } catch {
    return null;
  }
  if (!path || path.startsWith("/") || path.includes("\\") || /^[a-z][a-z0-9+.-]*:/i.test(path)) return null;
  const parts = baseDir ? baseDir.split("/") : [];
  for (const segment of path.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      if (parts.length === 0) return null;
      parts.pop();
    } else parts.push(segment);
  }
  return parts.length > 0 ? parts.join("/") : null;
}

function readText(zip: ZipArchive, path: string, notes: string[]): string {
  if (!zip.has(path)) throw new QuarantineError("epub_invalid", `missing ${path}`);
  return decodeText(zip.read(path), null, notes);
}

interface ManifestItem {
  path: string;
  mediaType: string;
  properties: string[];
}

export function parseEpub(
  bytes: Uint8Array,
  input: ReaderDocument["input"],
  omitted: Omissions,
  notes: string[],
): ReaderDocument {
  if (!(bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4))
    throw new QuarantineError("epub_invalid", "not a ZIP archive");
  const zip = readZip(bytes);
  if (!zip.has("mimetype")) notes.push("EPUB has no mimetype entry");
  else if (new TextDecoder().decode(zip.read("mimetype")).trim() !== "application/epub+zip")
    notes.push("EPUB mimetype entry is not application/epub+zip");

  let packagePath: string | null = null;
  for (const tok of tokenize(readText(zip, "META-INF/container.xml", notes), "xml"))
    if (tok.type === "start" && local(tok.name) === "rootfile") {
      const fullPath = attr(tok, "full-path");
      packagePath = fullPath ? resolveInArchive("", fullPath) : null;
      if (packagePath) break;
    }
  if (!packagePath) throw new QuarantineError("epub_invalid", "container.xml names no package document");

  // The package document: metadata, manifest and spine.
  const packageDir = dirname(packagePath);
  const manifest = new Map<string, ManifestItem>();
  const spineIds: string[] = [];
  let ncxId: string | null = null;
  let title: string | null = null;
  let language: string | null = null;
  let inMetadata = false;
  let capture: { field: "title" | "language"; text: string } | null = null;
  for (const tok of tokenize(readText(zip, packagePath, notes), "xml")) {
    if (tok.type === "text") {
      if (capture) capture.text += tok.text;
      continue;
    }
    const name = local(tok.name);
    if (tok.type === "end") {
      if (name === "metadata") inMetadata = false;
      if (capture && name === capture.field) {
        if (capture.field === "title") title ??= collapse(capture.text) || null;
        else language ??= validLanguage(capture.text);
        capture = null;
      }
      continue;
    }
    if (name === "metadata") inMetadata = !tok.selfClosing;
    else if (inMetadata && (name === "title" || name === "language") && !tok.selfClosing)
      capture = { field: name, text: "" };
    else if (name === "item") {
      const id = attr(tok, "id");
      const href = attr(tok, "href");
      const path = href ? resolveInArchive(packageDir, href) : null;
      if (id && path && !manifest.has(id))
        manifest.set(id, {
          path,
          mediaType: (attr(tok, "media-type") ?? "").toLowerCase(),
          properties: (attr(tok, "properties") ?? "").split(/\s+/).filter(Boolean),
        });
      else if (id && href && !path) omitted.add("manifest item outside the archive");
    } else if (name === "spine") ncxId = attr(tok, "toc");
    else if (name === "itemref") {
      const idref = attr(tok, "idref");
      if (idref) spineIds.push(idref);
    }
  }

  const spine: string[] = [];
  for (const id of spineIds) {
    const item = manifest.get(id);
    if (!item) {
      omitted.add("spine item missing from the manifest");
      continue;
    }
    if (!CONTENT_TYPES.has(item.mediaType)) {
      omitted.add("spine item that is not a text document");
      continue;
    }
    if (!spine.includes(item.path)) spine.push(item.path);
  }
  if (spine.length === 0) throw new QuarantineError("epub_invalid", "the spine has no readable document");
  const inSpine = new Set(spine);
  const resolver = (docPath: string) => (href: string) =>
    classifyHref(href, docPath, (rel) => {
      const target = resolveInArchive(dirname(docPath), rel);
      return target && inSpine.has(target) ? target : null;
    });

  const budget = { elements: 0 };
  const parts: SourcePart[] = [];
  for (const path of spine) {
    const tree = buildTree(tokenize(readText(zip, path, notes), "html"), {
      resolveHref: resolver(path),
      omitted,
      budget,
    });
    title ??= tree.title;
    language ??= tree.language;
    parts.push({ doc: path, root: tree.root, label: null });
  }

  // The table of contents: the EPUB 3 navigation document, else the EPUB 2 NCX.
  let toc: TocTarget[] | null = null;
  const nav = [...manifest.values()].find((m) => m.properties.includes("nav"));
  const ncx = ncxId ? manifest.get(ncxId) : undefined;
  const target = (fromDir: string, href: string) => {
    const hash = href.indexOf("#");
    const doc = resolveInArchive(fromDir, hash === -1 ? href : href.slice(0, hash));
    if (!doc || !inSpine.has(doc)) return null;
    return { doc, fragment: hash === -1 ? null : decodeSafe(href.slice(hash + 1)) };
  };
  if (nav && zip.has(nav.path)) toc = readNav(readText(zip, nav.path, notes), dirname(nav.path), target);
  else if (ncx && zip.has(ncx.path)) toc = readNcx(readText(zip, ncx.path, notes), dirname(ncx.path), target);
  if (toc)
    for (const part of parts)
      part.label = toc.find((t) => t.doc === part.doc && t.fragment === null)?.label ?? null;

  return assemble(input, { title, language }, parts, toc, omitted, [...new Set(notes)]);
}

function decodeSafe(s: string): string | null {
  try {
    return decodeURIComponent(s) || null;
  } catch {
    return s || null;
  }
}

type Target = (fromDir: string, href: string) => { doc: string; fragment: string | null } | null;

/** EPUB 3: the links of the <nav epub:type="toc"> list (or the first nav), nesting as the level. */
function readNav(text: string, dir: string, target: Target): TocTarget[] {
  const entries: TocTarget[] = [];
  let navDepth = 0;
  let chosen = false;
  let listDepth = 0;
  let link: { href: string; text: string } | null = null;
  for (const tok of tokenize(text, "html")) {
    if (tok.type === "start" && tok.name === "nav" && !tok.selfClosing) {
      const type = (attr(tok, "type") ?? "").split(/\s+/);
      if (navDepth === 0 && !chosen && (type.includes("toc") || attr(tok, "role") === "doc-toc")) {
        chosen = true;
        navDepth = 1;
      } else if (navDepth > 0) navDepth++;
      continue;
    }
    if (navDepth === 0) continue;
    if (tok.type === "end" && tok.name === "nav") {
      navDepth--;
      continue;
    }
    if (tok.type === "start" && tok.name === "ol" && !tok.selfClosing) listDepth++;
    else if (tok.type === "end" && tok.name === "ol") listDepth--;
    else if (tok.type === "start" && tok.name === "a") link = { href: attr(tok, "href") ?? "", text: "" };
    else if (tok.type === "text" && link) link.text += tok.text;
    else if (tok.type === "end" && tok.name === "a" && link) {
      const t = target(dir, link.href);
      if (t) entries.push({ ...t, label: link.text, level: Math.max(1, listDepth) });
      link = null;
    }
  }
  return entries;
}

/** EPUB 2: navPoint labels and content sources, nesting as the level. */
function readNcx(text: string, dir: string, target: Target): TocTarget[] {
  const entries: TocTarget[] = [];
  const points: Array<{ label: string }> = [];
  let inLabelText = false;
  for (const tok of tokenize(text, "xml")) {
    if (tok.type === "text") {
      const top = points[points.length - 1];
      if (inLabelText && top) top.label += tok.text;
      continue;
    }
    const name = local(tok.name);
    if (tok.type === "start") {
      if (name === "navPoint" && !tok.selfClosing) points.push({ label: "" });
      else if (name === "text") inLabelText = !tok.selfClosing;
      else if (name === "content" && points.length > 0) {
        const t = target(dir, attr(tok, "src") ?? "");
        const top = points[points.length - 1] as { label: string };
        if (t) entries.push({ ...t, label: top.label, level: points.length });
      }
    } else if (name === "navPoint") points.pop();
    else if (name === "text") inLabelText = false;
  }
  return entries;
}

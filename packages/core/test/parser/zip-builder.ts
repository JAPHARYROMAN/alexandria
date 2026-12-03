// Builds ZIP archives and EPUBs for the parser tests (M04-T03). Every archive is SYNTHETIC. The
// knobs forge the fields a hostile archive lies about: declared sizes, CRC-32, flags, the compression
// method, entries that share one local header (overlap), and the ZIP64 marker.
import { crc32, deflateRawSync } from "node:zlib";

export interface ZipFile {
  name: string;
  data: Uint8Array | string;
  /** 0 store, 8 deflate (default). */
  method?: 0 | 8;
  /** Forged fields, written to both headers. */
  declaredSize?: number;
  crc?: number;
  flags?: number;
  methodField?: number;
  /** This entry's directory record points at the local header of the named earlier entry. */
  sameDataAs?: string;
}

const bytes = (d: Uint8Array | string) => (typeof d === "string" ? new TextEncoder().encode(d) : d);

export function buildZip(files: ZipFile[], options: { zip64?: boolean } = {}): Uint8Array {
  const local: Buffer[] = [];
  const central: Buffer[] = [];
  const offsets = new Map<string, { offset: number; header: Buffer }>();
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, "utf8");
    const raw = bytes(f.data);
    const method = f.method ?? 8;
    const data = method === 8 ? deflateRawSync(raw) : Buffer.from(raw);
    const flags = f.flags ?? 0x800;
    const methodField = f.methodField ?? method;
    const crc = f.crc ?? crc32(raw) >>> 0;
    const usize = f.declaredSize ?? raw.byteLength;
    const fields = (h: Buffer, at: number) => {
      h.writeUInt16LE(flags, at);
      h.writeUInt16LE(methodField, at + 2);
      h.writeUInt32LE(crc, at + 8);
      h.writeUInt32LE(data.byteLength, at + 12);
      h.writeUInt32LE(usize, at + 16);
      h.writeUInt16LE(name.byteLength, at + 20);
    };
    let entryOffset = offset;
    let cdFields: Buffer;
    if (f.sameDataAs) {
      const shared = offsets.get(f.sameDataAs);
      if (!shared) throw new Error(`no earlier entry ${f.sameDataAs}`);
      entryOffset = shared.offset;
      cdFields = shared.header;
    } else {
      const lh = Buffer.alloc(30);
      lh.writeUInt32LE(0x04034b50, 0);
      lh.writeUInt16LE(20, 4);
      fields(lh, 6);
      local.push(lh, name, data);
      offset += 30 + name.byteLength + data.byteLength;
      cdFields = lh;
      offsets.set(f.name, { offset: entryOffset, header: lh });
    }
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    // Flags, method, CRC and sizes: those of the local header this record points at.
    cdFields.copy(ch, 8, 6, 26);
    ch.writeUInt16LE(name.byteLength, 28);
    ch.writeUInt32LE(entryOffset, 42);
    central.push(ch, name);
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  const count = options.zip64 ? 0xffff : files.length;
  end.writeUInt16LE(count, 8);
  end.writeUInt16LE(count, 10);
  end.writeUInt32LE(cd.byteLength, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...local, cd, end]));
}

export interface EpubSpec {
  title?: string;
  language?: string;
  /** Content documents in spine order: [path inside OEBPS/, XHTML]. */
  chapters: Array<[string, string]>;
  /** An EPUB 3 nav document's <nav epub:type="toc"> list items, as XHTML. */
  nav?: string;
  /** An EPUB 2 NCX navMap body. */
  ncx?: string;
  /** Extra manifest items and archive entries. */
  extraItems?: string;
  extraFiles?: ZipFile[];
  containerPath?: string;
}

export const xhtml = (body: string, head = "") =>
  `<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>SYNTHETIC</title>${head}</head><body>${body}</body></html>`;

/** A SYNTHETIC EPUB: mimetype (stored, first), container, package document, chapters, nav or NCX. */
export function buildEpub(spec: EpubSpec): Uint8Array {
  const items = spec.chapters
    .map(([path], i) => `<item id="c${i}" href="${path}" media-type="application/xhtml+xml"/>`)
    .join("");
  const spine = spec.chapters.map((_, i) => `<itemref idref="c${i}"/>`).join("");
  const opf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">synthetic</dc:identifier>
<dc:title>${spec.title ?? "SYNTHETIC test book"}</dc:title><dc:language>${spec.language ?? "en"}</dc:language></metadata>
<manifest>${items}${spec.nav ? '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>' : ""}${spec.ncx ? '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>' : ""}${spec.extraItems ?? ""}</manifest>
<spine${spec.ncx ? ' toc="ncx"' : ""}>${spine}</spine></package>`;
  const files: ZipFile[] = [
    { name: "mimetype", data: "application/epub+zip", method: 0 },
    {
      name: "META-INF/container.xml",
      data: `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="${spec.containerPath ?? "OEBPS/content.opf"}" media-type="application/oebps-package+xml"/></rootfiles></container>`,
    },
    { name: "OEBPS/content.opf", data: opf },
    ...spec.chapters.map(([path, body]) => ({ name: `OEBPS/${path}`, data: body })),
  ];
  if (spec.nav)
    files.push({
      name: "OEBPS/nav.xhtml",
      data: xhtml(`<nav epub:type="toc"><h1>Contents</h1><ol>${spec.nav}</ol></nav>`),
    });
  if (spec.ncx)
    files.push({
      name: "OEBPS/toc.ncx",
      data: `<?xml version="1.0"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><navMap>${spec.ncx}</navMap></ncx>`,
    });
  files.push(...(spec.extraFiles ?? []));
  return buildZip(files);
}

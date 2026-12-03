// A minimal, defensive ZIP reader for EPUB (M04-T03, ADR-010). It reads the central directory and
// inflates single entries in memory; nothing is ever written to disk. An archive is refused
// (QuarantineError) rather than partly read when it is:
//   - malformed: no end record, entries outside the file, a local header that does not match,
//     a size or CRC-32 that differs from the directory;
//   - unsupported: ZIP64, multi-disk, encrypted entries, a compression method other than store or
//     deflate (refused when that entry is read);
//   - a bomb: too many entries, a declared or actual size over the limits, a high compression ratio,
//     or entries whose data overlap (one compressed stream reused under many names);
//   - unsafe paths: absolute, drive-letter, backslash, "..", control characters, or duplicates.
// This module runs inside the parser process: it imports nothing outside this directory.
import { crc32, inflateRawSync } from "node:zlib";
import { LIMITS, QuarantineError } from "./limits.ts";

export interface ZipEntry {
  name: string;
  method: number;
  flags: number;
  crc32: number;
  compressedSize: number;
  uncompressedSize: number;
  localOffset: number;
  dataStart: number;
}

export interface ZipArchive {
  names(): string[];
  has(name: string): boolean;
  /** The entry's bytes, checked against its size and CRC-32. */
  read(name: string): Uint8Array;
}

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const MIB = 1024 * 1024;

function safeName(name: string): boolean {
  if (name.length === 0 || name.length > 1024) return false;
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what is refused
  if (/[\u0000-\u001f\\]/.test(name) || name.startsWith("/") || /^[A-Za-z]:/.test(name)) return false;
  return !name.split("/").some((segment) => segment === ".." || segment === ".");
}

export function readZip(bytes: Uint8Array): ZipArchive {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (o: number) => view.getUint16(o, true);
  const u32 = (o: number) => view.getUint32(o, true);
  const invalid = (detail: string): never => {
    throw new QuarantineError("zip_invalid", detail);
  };

  let eocd = -1;
  for (let p = bytes.length - 22; p >= Math.max(0, bytes.length - 22 - 65_535); p--)
    if (u32(p) === EOCD) {
      eocd = p;
      break;
    }
  if (eocd === -1) invalid("no end of central directory record");
  const disk = u16(eocd + 4);
  const cdDisk = u16(eocd + 6);
  const count = u16(eocd + 10);
  const cdSize = u32(eocd + 12);
  const cdOffset = u32(eocd + 16);
  if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff)
    throw new QuarantineError("zip_unsupported", "ZIP64 archives are not supported");
  if (disk !== 0 || cdDisk !== 0)
    throw new QuarantineError("zip_unsupported", "multi-disk archives are not supported");
  if (count > LIMITS.zip.entries)
    throw new QuarantineError("zip_bomb", `more than ${LIMITS.zip.entries} entries`);
  if (cdOffset + cdSize > eocd) invalid("the central directory lies outside the archive");

  const entries = new Map<string, ZipEntry>();
  let declaredTotal = 0;
  let p = cdOffset;
  for (let i = 0; i < count; i++) {
    if (p + 46 > eocd || u32(p) !== CENTRAL) invalid(`central directory entry ${i} is malformed`);
    const flags = u16(p + 8);
    const method = u16(p + 10);
    const crc = u32(p + 16);
    const compressedSize = u32(p + 20);
    const uncompressedSize = u32(p + 24);
    const nameLength = u16(p + 28);
    const extraLength = u16(p + 30);
    const commentLength = u16(p + 32);
    const localOffset = u32(p + 42);
    if (p + 46 + nameLength > eocd) invalid(`central directory entry ${i} is truncated`);
    const raw = bytes.subarray(p + 46, p + 46 + nameLength);
    let name: string;
    try {
      name = new TextDecoder(flags & 0x800 ? "utf-8" : "latin1", { fatal: true }).decode(raw);
    } catch {
      return invalid(`entry ${i} has a name that is not valid UTF-8`);
    }
    p += 46 + nameLength + extraLength + commentLength;
    if (name.endsWith("/")) continue; // a directory
    if (!safeName(name))
      throw new QuarantineError("zip_path", `unsafe entry name ${JSON.stringify(name.slice(0, 120))}`);
    if (entries.has(name))
      throw new QuarantineError("zip_path", `duplicate entry name ${JSON.stringify(name.slice(0, 120))}`);
    if (flags & 0x1) throw new QuarantineError("zip_unsupported", `entry ${name} is encrypted`);
    if (uncompressedSize > LIMITS.zip.entryBytes)
      throw new QuarantineError("zip_bomb", `entry ${name} declares ${uncompressedSize} bytes`);
    if (uncompressedSize > MIB && uncompressedSize > compressedSize * LIMITS.zip.ratio)
      throw new QuarantineError("zip_bomb", `entry ${name} has a compression ratio over ${LIMITS.zip.ratio}`);
    declaredTotal += uncompressedSize;
    if (declaredTotal > LIMITS.zip.totalBytes)
      throw new QuarantineError(
        "zip_bomb",
        `entries declare more than ${LIMITS.zip.totalBytes} bytes in all`,
      );
    if (localOffset + 30 > cdOffset || u32(localOffset) !== LOCAL)
      invalid(`entry ${name} has no local header`);
    const dataStart = localOffset + 30 + u16(localOffset + 26) + u16(localOffset + 28);
    if (dataStart + compressedSize > cdOffset) invalid(`entry ${name} extends past its data area`);
    entries.set(name, {
      name,
      method,
      flags,
      crc32: crc,
      compressedSize,
      uncompressedSize,
      localOffset,
      dataStart,
    });
  }
  // Overlapping entries: the same compressed bytes reachable under several names.
  const ordered = [...entries.values()].sort((a, b) => a.localOffset - b.localOffset);
  for (let i = 1; i < ordered.length; i++) {
    const prev = ordered[i - 1] as ZipEntry;
    if ((ordered[i] as ZipEntry).localOffset < prev.dataStart + prev.compressedSize)
      throw new QuarantineError("zip_bomb", "entries overlap in the archive");
  }

  let inflatedTotal = 0;
  return {
    names: () => [...entries.keys()].sort(),
    has: (name) => entries.has(name),
    read(name) {
      const e = entries.get(name);
      if (!e) throw new QuarantineError("epub_invalid", `missing entry ${name}`);
      const data = bytes.subarray(e.dataStart, e.dataStart + e.compressedSize);
      let out: Uint8Array;
      if (e.method === 0) out = data;
      else if (e.method === 8) {
        try {
          out = inflateRawSync(data, { maxOutputLength: Math.max(1, e.uncompressedSize) });
        } catch (x) {
          if ((x as NodeJS.ErrnoException).code === "ERR_BUFFER_TOO_LARGE")
            throw new QuarantineError("zip_bomb", `entry ${name} inflates beyond its declared size`);
          return invalid(`entry ${name} does not inflate: ${(x as Error).message.slice(0, 120)}`);
        }
      } else
        throw new QuarantineError("zip_unsupported", `entry ${name} uses compression method ${e.method}`);
      if (out.byteLength !== e.uncompressedSize) invalid(`entry ${name} is not its declared size`);
      if (crc32(out) >>> 0 !== e.crc32) invalid(`entry ${name} fails its CRC-32 check`);
      inflatedTotal += out.byteLength;
      if (inflatedTotal > LIMITS.zip.totalBytes)
        throw new QuarantineError("zip_bomb", `more than ${LIMITS.zip.totalBytes} bytes inflated`);
      return out;
    },
  };
}

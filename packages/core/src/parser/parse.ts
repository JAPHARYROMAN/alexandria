// Entry of the isolated parser (M04-T03, ADR-010): bytes and a declared media type in, a safe reader
// document or a stated quarantine reason out. Pure and deterministic: no clock, no randomness, no
// I/O, so the same input and parser version always give the same output bytes. Any other error is
// a crash, reported by the process that runs it (processing/run-parser.ts).
// This module runs inside the parser process: it imports nothing outside this directory.
import { createHash } from "node:crypto";
import { Omissions, type ReaderDocument } from "./document.ts";
import { parseEpub } from "./epub.ts";
import { parseHtml, parseText } from "./formats.ts";
import { LIMITS, QuarantineError, type QuarantineReason } from "./limits.ts";

export type ParseOutcome =
  | { status: "ok"; document: ReaderDocument }
  | { status: "quarantined"; reason: QuarantineReason; detail: string };

export const SUPPORTED_MEDIA_TYPES = [
  "text/plain",
  "text/html",
  "application/xhtml+xml",
  "application/epub+zip",
] as const;

export function parseDocument(bytes: Uint8Array, mediaType: string): ParseOutcome {
  try {
    if (bytes.byteLength === 0) throw new QuarantineError("empty", "the input is empty");
    if (bytes.byteLength > LIMITS.inputBytes)
      throw new QuarantineError("too_large", `the input exceeds ${LIMITS.inputBytes} bytes`);
    const input = {
      sha256: createHash("sha256").update(bytes).digest("hex"),
      mediaType,
      byteSize: bytes.byteLength,
    };
    const omitted = new Omissions();
    const notes: string[] = [];
    let document: ReaderDocument;
    if (mediaType === "text/plain") document = parseText(bytes, input, omitted, notes);
    else if (mediaType === "text/html" || mediaType === "application/xhtml+xml")
      document = parseHtml(bytes, input, omitted, notes);
    else if (mediaType === "application/epub+zip") document = parseEpub(bytes, input, omitted, notes);
    else
      throw new QuarantineError(
        "unsupported_media_type",
        `media type ${mediaType.slice(0, 100)} is not parsed`,
      );
    return { status: "ok", document };
  } catch (e) {
    if (e instanceof QuarantineError) return { status: "quarantined", reason: e.reason, detail: e.message };
    throw e;
  }
}

/** The stored form of a reader document: its JSON, UTF-8 encoded (key order fixed by construction). */
export function serializeDocument(document: ReaderDocument): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(document));
}

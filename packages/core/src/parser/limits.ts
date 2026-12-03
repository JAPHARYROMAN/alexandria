// Limits and the quarantine error of the isolated parser (M04-T03, ADR-010). The process-level
// limits (time, memory, no network) are set by the runner (processing/run-parser.ts); these bound
// the work done on one input, so a hostile file is refused with a stated reason, not a crash.

/** Version of the parser and its output format. Change it whenever the output for some input changes. */
export const PARSER_NAME = "alexandria-parser";
export const PARSER_VERSION = "1.0.0";
export const READER_MEDIA_TYPE = "application/vnd.alexandria.reader+json";

export const LIMITS = {
  /** Input bytes (the object store's own limit). */
  inputBytes: 64 * 1024 * 1024,
  /** Serialized output bytes. */
  outputBytes: 64 * 1024 * 1024,
  /** Elements kept in the output tree, all sections together. */
  elements: 500_000,
  /** Element nesting; deeper elements are unwrapped (their text is kept). */
  depth: 128,
  sections: 5_000,
  tocEntries: 10_000,
  zip: {
    entries: 10_000,
    /** Declared and actual uncompressed size of one entry. */
    entryBytes: 64 * 1024 * 1024,
    /** Uncompressed bytes read from one archive. */
    totalBytes: 256 * 1024 * 1024,
    /** Compression ratio allowed for entries over 1 MiB. */
    ratio: 200,
  },
} as const;

/** Why an input is not parsed. Each is stated to the operator and recorded with the artifact. */
export type QuarantineReason =
  | "unsupported_media_type"
  | "empty"
  | "too_large"
  | "binary_content"
  | "zip_invalid"
  | "zip_unsupported"
  | "zip_bomb"
  | "zip_path"
  | "epub_invalid"
  | "too_many_elements"
  | "too_many_sections"
  | "output_too_large";

export class QuarantineError extends Error {
  readonly reason: QuarantineReason;
  constructor(reason: QuarantineReason, detail: string) {
    super(detail);
    this.name = "QuarantineError";
    this.reason = reason;
  }
}

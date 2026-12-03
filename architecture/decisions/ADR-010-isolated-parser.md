# ADR-010 — Isolated parser: own readers, a permission-restricted process, safe output by construction (M04-T03)

Status: **ACCEPTED within delegated authority.** The founder decided at M04 start (2026-12-02) that text, HTML and EPUB parsing is done in TypeScript, isolated from the application, with no new dependency without approval. The design inside that is the CEA's, listed for founder visibility in the M04 handover.
Date: 2026-12-02 · Milestone: M04 (T03) · Requirements: AX-030.02, AX-027.03, AX-028.02 · Builds on: ADR-009 (artifact storage), ADR-005 (forward-only migrations)

## Context
- M04 turns stored originals (Project Gutenberg texts and EPUBs, staff uploads) into something a reader can display.
- Every input is untrusted. A hostile file may carry scripts, event handlers, external resources, entity or zip bombs, path traversal, or simply be malformed or huge.
- T03 acceptance:
  - a hostile corpus is sanitized or quarantined, and no output contains script or a reference that would fetch from outside;
  - a parser crash or timeout leaves the original intact and the job in an explained error state;
  - the same input parsed twice gives the same output hash.
- AX-030.02: each derivative records its process version, input hash, output hash, creation time and rights basis.

## Options considered
1. **Parsing libraries** (an HTML5 parser, a sanitizer, a ZIP library). Each is a new dependency tree that needs founder approval, and a sanitizer that edits a DOM still has to be trusted not to let through what it did not anticipate.
   - Not chosen. The readers are written here: a tokenizer (276 lines), a ZIP reader (163), an EPUB reader (249), the document builder (582). About 1,950 lines in all, with no new npm dependency.
2. **Sanitize by removal, or rebuild from an allowlist.**
   - Rebuild was chosen. The output is not the input with dangerous parts taken out. It is a new document built only from allowlisted elements and attributes, with every text and attribute value escaped on output. Anything not named is dropped or unwrapped.
3. **Isolation:** in-process, a worker thread, a container, or a child process under Node's permission model.
   - A child process under the permission model was chosen. It needs nothing beyond Node, runs the same on Windows and Linux, and its restrictions are tested, not assumed. A container per parse would need Docker in production and is not justified for G1 volumes.

## Decision
1. **A separate process per parse** (`packages/core/src/processing/run-parser.ts` spawning `parser/worker.ts`):
   - Flags: `--permission`, `--allow-fs-read` for the worker's own directory only, `--disallow-code-generation-from-strings`, `--max-old-space-size` (512 MB by default).
   - Environment: empty (`env: {}`).
   - Input on stdin, one JSON outcome line on stdout.
   - The parent kills the child at the deadline (60 s by default) or when its output passes twice the output limit plus 1 MiB.
   - Tested denials inside the child: fetch, sockets, DNS, reading files elsewhere, writing any file, child processes and worker threads all give `ERR_ACCESS_DENIED`; `eval` gives `EvalError`. A local server sees no connection.
2. **Every outcome is classified.**
   - `ok`: the document, its bytes and their SHA-256. The parent checks that the document names the SHA-256 of the input it was sent.
   - `quarantined` with a reason: unsupported_media_type, empty, too_large, binary_content, zip_invalid, zip_unsupported, zip_bomb, zip_path, epub_invalid, too_many_elements, too_many_sections, output_too_large.
   - `failed` with a class:
     - `parse_timeout`: killed at the deadline;
     - `parse_memory`: heap exhausted;
     - `parse_crash`: non-zero exit; the detail is the last error line, never stack frames;
     - `parse_protocol`: no parseable outcome, or an outcome for other bytes.
3. **Limits** (`parser/limits.ts`):

   | Limit | Value |
   |---|---|
   | Input and output | 64 MiB each |
   | Elements per document | 500,000 |
   | Depth | 128 (deeper elements are unwrapped) |
   | Sections; table-of-contents entries | 5,000; 10,000 |
   | Attributes per element | 64 |
   | ZIP entries | 10,000 |
   | ZIP entry; all entries inflated | 64 MiB; 256 MiB |
   | ZIP compression ratio | 200 (entries over 1 MiB) |

4. **The tokenizer** never expands entities beyond the HTML named and numeric references, skips DOCTYPE internal subsets (no entity bomb can grow), treats script-like elements as raw text, and runs in linear time on pathological markup.
5. **The ZIP reader** trusts nothing in the archive:
   - ZIP64, multi-disk, encrypted entries and compression methods other than stored and deflate are refused.
   - Names must be relative, without `..`, backslashes, drive letters or control characters; duplicates are refused.
   - Entries whose data overlap are refused.
   - Inflation is bounded by the declared size (`maxOutputLength`); size and CRC-32 are checked; the total is capped.
6. **The EPUB reader** follows only paths that resolve inside the archive (`resolveInArchive`), reads the OPF for title, language, manifest and spine, and takes the table of contents from the EPUB 3 nav or the EPUB 2 NCX. Each spine document is a section; links between them resolve to anchors.
7. **The output** (`application/vnd.alexandria.reader+json`, format `alexandria.reader/1`):
   - Title, language, a table of contents, sections of sanitized XHTML, a list of what was omitted (by kind and count) and notes on assumptions made.
   - Elements whose content is dangerous or unreadable as text (script, style, template, iframe, object, svg, math, media, forms and so on) are dropped with their content. Images become `[Image: alt]`.
   - Attributes: only lang, dir, title, colspan, rowspan, scope, start, type, reversed, plus generated `id` and `href`.
   - Links: internal links become `#anchor` links to a target that exists. Absolute `http(s)` links with a host are kept with `rel="nofollow noopener noreferrer"`; a browser follows them only when clicked, and nothing in the output is fetched on display. Every other scheme (`javascript:`, `data:`, `vbscript:`, protocol-relative, ...) is dropped.
   - Anchors: section `s<n>`; block elements and elements that had an id get `s<n>-<k>`, in document order. They do not depend on attributes or the original ids, so they stay stable when markup changes around unchanged text.
8. **Determinism.** No clock and no randomness in the parser; fixed key and attribute order; the document names the processor version and the input SHA-256. The same input gives the same bytes in two separate processes.
9. **Text decoding.** BOMs are honoured (UTF-8, UTF-16). A declared Windows-1252-family charset is used. Otherwise strict UTF-8, falling back to Windows-1252 with a note. A NUL byte means binary content. Plain text is split into paragraphs at blank lines; a one-line paragraph naming a chapter, book, part, act and so on starts a new section.
10. **The job** (`processing/parse-job.ts`, queue `artifacts`, kind `artifact.parse`):
    - `requestParse` needs the permission `artifact.process` (admin) and a stored original. It is idempotent per artifact and processor version. A retry is accepted only after a failure, never after quarantine.
    - The handler (actor `system:parser`) needs a granted `transform` decision (`evaluateRights`); otherwise the request is settled as `transform_not_permitted`.
    - It reads the original through `readArtifact` (fixity checked). A damaged, missing or withdrawn original is `original_unavailable`; an unreachable store is retried.
    - On success the derivative is written to every store, then one transaction records it (`insertDerivative`: processor, version, input SHA-256, output SHA-256, creation time, the transform rights basis, copies, fixity checks, audit `artifact.derive`, a `work.changed` event) and marks the request succeeded.
    - Every request's state is in `artifact_processing` (pending, succeeded, quarantined, failed, with reason and detail). The job records the error class and message.
    - The original is only ever read.
11. **Migration 0013:**
    - The stored-record check applies only to originals (a derivative's provenance is its manifest).
    - One derivative per original, processor and version (unique index).
    - The `artifact_processing` table, whose checks tie `succeeded` to a derivative and `quarantined`/`failed` to a reason.

## Consequences and known limits
- **Heuristics.** Plain-text chapter detection and the Windows-1252 fallback are guesses, recorded in the document's notes. A text in another legacy encoding is read wrongly, not refused.
- **No CSS and no images.** Styles are dropped and images become their alt text. Images from EPUBs could later become derivatives of their own.
- **Memory outside the V8 heap** (buffers) is bounded only by the input, entry and output size limits, not by `--max-old-space-size`.
- **Windows environment.** On Windows libuv always gives a child 11 system variables (PATH, SYSTEMROOT, TEMP, USERNAME and others). No variable of the application's reaches it (tested with a planted one). On Linux the environment is empty.
- **The permission model is Node's.** It is stable in Node 26, and the denials are tested on every run, but it is not an OS sandbox. A container or OS-level sandbox can be added before untrusted uploads are open to non-staff users.
- **Gutenberg boilerplate** (licence header and footer) is not stripped. That belongs to the Gutenberg pipeline (M04-T04), which is blocked with T01.
- **Validated as HTML, not by a browser.** The safety check in the tests is independent of the parser's tokenizer, but it is not a browser. The reader (M04-T05) should also serve sections under a strict Content-Security-Policy.

## Verification (2026-12-02, Windows 11, Node 26.13.1)
- Hostile corpus: 43 cases (scripts in many disguises, event handlers and dangerous schemes, external resources, an entity bomb, malformed markup, control characters, deep nesting, pathological markup, oversize, empty, binary, zip bombs, overlap, entry count, duplicates, path traversal, ZIP64, encryption, CRC, truncation, hostile EPUB content). Each output is checked by an allowlist validator independent of the parser.
- Isolation: 7 cases (the denials, timeout of a hanging worker and of the real parser, heap exhaustion, crash, protocol violations, output flood).
- Reader documents: 8 cases, including determinism across two processes for text, HTML and both EPUB versions.
- Parse job: 7 cases on PGlite and on PostgreSQL 19.0, including crash then retry, timeout, quarantine without retry, refused transform and a damaged original.
- Mutation checks: `tools/m04/mutation-check-t03.mjs`, 26 mutants, all caught (output escaping and allowlists, link schemes, limits, every ZIP defence, archive paths, the permission flag, the environment, the deadline, heap classification, the input check, the transform decision, retry rules, the manifest, uniqueness and anchor determinism).
- Full suite: `npm run verify` exit 0 (core PGlite 367 pass + 6 skipped; web 30/30); `npm run test:pg` with the S3 server 399/399. Evidence is in `verification/evidence/M04/`.

## Rollback
- Migration 0013 is forward-only (ADR-005). A rollback would be a new migration dropping `artifact_processing` and the derivative index, once no derivative is stored.
- The parser has no callers outside `parse-job.ts`.

## Approver
- Founder: TypeScript parsing, isolated, no new dependency without approval (2026-12-02).
- CEA: the design above.

// Staff contributions (M04-T06, AX-028.01-03, ADR-011).
//
// The flow: a staff member states provenance, a rights claim and consent (createContribution), then
// gives content: a file or pasted text (addVersion), which is type- and size-checked, stored unchanged
// as an original owned by the contribution, and parsed in the isolated parser (M04-T03). The parser's
// title and language are offered as suggestions, never applied by themselves; staff correct metadata
// by recorded edits (editMetadata) and submit (submitForReview). Another reviewer, never the uploader,
// approves or rejects (reviewContribution). Approval publishes in one transaction: the work (new, or
// the existing one the metadata names) and a new edition are created, the parsed version's artifacts
// move to the edition, and the reviewer's rights decisions are recorded. Until then nothing of the
// contribution is in the catalogue, and the database refuses every shortcut (migration 0014).
import { createHash } from "node:crypto";
import { type RightsAction, recordRightsDecision } from "../admission/rights.ts";
import { InvalidHistoricalDate, parseHistoricalDate } from "../catalogue/historical-date.ts";
import { normalizeTitle } from "../catalogue/text.ts";
import { createEdition, createWork } from "../catalogue/works.ts";
import { type Actor, authorize, systemActor } from "../identity/authz.ts";
import { LIMITS, PARSER_NAME, PARSER_VERSION } from "../parser/limits.ts";
import { recordAudit } from "../platform/audit.ts";
import { type Database, maybeOne, one, type Sql } from "../platform/db.ts";
import { processingState, requestParse } from "../processing/parse-job.ts";
import { insertOriginal, type StoreSet } from "../storage/artifacts.ts";

export const CONSENT_VERSION = "alexandria.contribution-consent/1";
export const CONSENT_TEXT = [
  "I confirm that what I stated about where this material comes from and about its rights is true to the best of my knowledge.",
  "I agree that Alexandria keeps the original unchanged and processes it to make a readable text.",
  "If I also agree to publication: after a rights review by another reviewer, it may be published under the rights that reviewer records.",
  "I understand that publication can be restricted or removed later, if consent is withdrawn or a valid rights complaint is received.",
].join("\n");
export const CONSENT_SHA256 = createHash("sha256").update(CONSENT_TEXT, "utf8").digest("hex");

/** What the isolated parser reads (M04-T03). */
export const CONTRIBUTION_MEDIA_TYPES = [
  "text/plain",
  "text/html",
  "application/xhtml+xml",
  "application/epub+zip",
] as const;
export const MAX_CONTRIBUTION_BYTES = LIMITS.inputBytes;

export const RIGHTS_BASES = ["public_domain", "own_work", "open_licence", "permission", "unknown"] as const;
export type RightsBasis = (typeof RIGHTS_BASES)[number];
export type ContributionStatus = "draft" | "submitted" | "rejected" | "published";

export interface ContributionMetadata {
  title: string | null;
  creators: string[];
  language: string | null;
  date: string | null;
  edition_statement: string | null;
  publisher: string | null;
  notes: string | null;
  work: { kind: "new" } | { kind: "existing"; id: string };
}
export const METADATA_FIELDS = [
  "title",
  "creators",
  "language",
  "date",
  "edition_statement",
  "publisher",
  "notes",
  "work",
] as const satisfies ReadonlyArray<keyof ContributionMetadata>;
type Field = (typeof METADATA_FIELDS)[number];

export interface NewContribution {
  provenance: { origin: string; obtained: string };
  rightsClaim: { basis: RightsBasis; statement: string; licence?: string | null };
  consent: { store: boolean; process: boolean; publish: boolean };
  metadata?: Partial<ContributionMetadata>;
}

export type ContributionErrorCode =
  | "invalid"
  | "forbidden"
  | "self_review"
  | "not_found"
  | "conflict"
  | "empty"
  | "too_large"
  | "unsupported_media_type";

/** A refused contribution step, with a code the API maps to a status and a field when one is at fault. */
export class ContributionError extends Error {
  readonly code: ContributionErrorCode;
  readonly field: string | undefined;
  constructor(code: ContributionErrorCode, message: string, field?: string) {
    super(message);
    this.name = "ContributionError";
    this.code = code;
    this.field = field;
  }
}

const PROCESSOR = systemActor("system:contributions");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const LANGUAGE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;

function text(value: unknown, field: string, max: number, required: boolean): string | null {
  if (value === undefined || value === null) {
    if (required) throw new ContributionError("invalid", `${field} is required`, field);
    return null;
  }
  if (typeof value !== "string") throw new ContributionError("invalid", `${field} must be text`, field);
  const t = value.trim();
  if (t.length === 0) {
    if (required) throw new ContributionError("invalid", `${field} is required`, field);
    return null;
  }
  if (t.length > max)
    throw new ContributionError("invalid", `${field} is longer than ${max} characters`, field);
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what is refused
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(t))
    throw new ContributionError("invalid", `${field} contains control characters`, field);
  return t;
}

/** One metadata field, checked and normalised; `null` stands for unknown. */
function fieldValue(field: Field, value: unknown): ContributionMetadata[Field] {
  switch (field) {
    case "title":
      return text(value, field, 500, false);
    case "creators": {
      if (value === undefined || value === null) return [];
      if (!Array.isArray(value) || value.length > 20)
        throw new ContributionError("invalid", "creators must be a list of at most 20 names", field);
      return [...new Set(value.map((n) => text(n, field, 200, true) as string))];
    }
    case "language": {
      const v = text(value, field, 35, false);
      if (v !== null && !LANGUAGE.test(v))
        throw new ContributionError("invalid", "language must be a language tag such as en or fr-CA", field);
      return v;
    }
    case "date": {
      const v = text(value, field, 200, false);
      if (v !== null) {
        try {
          parseHistoricalDate(v);
        } catch (e) {
          if (e instanceof InvalidHistoricalDate)
            throw new ContributionError("invalid", `date is not understood: ${e.message}`, field);
          throw e;
        }
      }
      return v;
    }
    case "edition_statement":
      return text(value, field, 500, false);
    case "publisher":
      return text(value, field, 300, false);
    case "notes":
      return text(value, field, 2000, false);
    case "work": {
      if (value === undefined || value === null) return { kind: "new" };
      const w = value as { kind?: unknown; id?: unknown };
      if (w.kind === "new") return { kind: "new" };
      if (w.kind === "existing" && typeof w.id === "string" && UUID.test(w.id))
        return { kind: "existing", id: w.id };
      throw new ContributionError(
        "invalid",
        'work must be {"kind":"new"} or {"kind":"existing","id":<work id>}',
        field,
      );
    }
  }
}

function initialMetadata(given: Partial<ContributionMetadata> | undefined): ContributionMetadata {
  const m = (given ?? {}) as Record<string, unknown>;
  for (const k of Object.keys(m))
    if (!(METADATA_FIELDS as readonly string[]).includes(k))
      throw new ContributionError("invalid", `unknown metadata field "${k}"`, k);
  return Object.fromEntries(
    METADATA_FIELDS.map((f) => [f, fieldValue(f, m[f])]),
  ) as unknown as ContributionMetadata;
}

async function existingWork(sql: Sql, id: string): Promise<void> {
  const w = await maybeOne(sql, "select 1 from work where id = $1 and lifecycle = 'active'", [id]);
  if (!w) throw new ContributionError("invalid", `no active work ${id} in the catalogue`, "work");
}

/** Captures provenance, the rights claim and consent: nothing else is accepted before them. */
export async function createContribution(
  db: Database,
  actor: Actor,
  input: NewContribution,
  correlationId?: string,
): Promise<string> {
  authorize(actor, "contribution.upload");
  if (actor.kind !== "principal")
    throw new ContributionError("forbidden", "contributions are made by named staff");
  const p = (input?.provenance ?? {}) as Record<string, unknown>;
  const r = (input?.rightsClaim ?? {}) as Record<string, unknown>;
  const c = (input?.consent ?? {}) as Record<string, unknown>;
  const provenance = {
    origin: text(p.origin, "provenance.origin", 2000, true),
    obtained: text(p.obtained, "provenance.obtained", 2000, true),
  };
  if (!(RIGHTS_BASES as readonly unknown[]).includes(r.basis))
    throw new ContributionError(
      "invalid",
      `rights basis must be one of ${RIGHTS_BASES.join(", ")}`,
      "rights.basis",
    );
  const rightsClaim = {
    basis: r.basis as RightsBasis,
    statement: text(r.statement, "rights.statement", 2000, true),
    licence: text(r.licence, "rights.licence", 200, r.basis === "open_licence"),
  };
  for (const k of ["store", "process", "publish"])
    if (typeof c[k] !== "boolean")
      throw new ContributionError("invalid", `consent.${k} must be true or false`, `consent.${k}`);
  if (c.store !== true || c.process !== true)
    throw new ContributionError(
      "invalid",
      "consent to keeping and processing the material is needed before anything is accepted",
      "consent",
    );
  const metadata = initialMetadata(input?.metadata);
  if (metadata.work.kind === "existing") await existingWork(db, metadata.work.id);
  return db.transaction(async (tx) => {
    const { id } = await one<{ id: string }>(
      tx,
      `insert into contribution(uploader_id, provenance, rights_claim, consent, metadata)
       values ($1, $2, $3, $4, $5) returning id::text`,
      [
        actor.id,
        JSON.stringify(provenance),
        JSON.stringify(rightsClaim),
        JSON.stringify({
          version: CONSENT_VERSION,
          text_sha256: CONSENT_SHA256,
          store: true,
          process: true,
          publish: c.publish === true,
          given_at: new Date().toISOString(),
        }),
        JSON.stringify(metadata),
      ],
    );
    await recordAudit(tx, {
      actor,
      action: "contribution.create",
      objectKind: "contribution",
      objectId: id,
      after: { provenance, rightsClaim, metadata },
      details: { consentVersion: CONSENT_VERSION, publish: c.publish === true },
      correlationId: correlationId ?? null,
    });
    return id;
  });
}

/** The media type without parameters, if the parser reads it. */
export function contributionMediaType(declared: string | undefined): string {
  const t = (declared ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  if (!(CONTRIBUTION_MEDIA_TYPES as readonly string[]).includes(t))
    throw new ContributionError(
      "unsupported_media_type",
      `${t || "no media type"} is not accepted; give ${CONTRIBUTION_MEDIA_TYPES.join(", ")}`,
    );
  return t;
}

const startsWith = (b: Uint8Array, sig: number[]) => sig.every((x, i) => b[i] === x);
const EXECUTABLE: Array<[string, number[]]> = [
  ["a Windows executable", [0x4d, 0x5a]],
  ["an ELF executable", [0x7f, 0x45, 0x4c, 0x46]],
  ["a Mach-O executable", [0xcf, 0xfa, 0xed, 0xfe]],
  ["a Mach-O executable", [0xfe, 0xed, 0xfa, 0xce]],
  ["a Java class or Mach-O file", [0xca, 0xfe, 0xba, 0xbe]],
  ["a PDF", [0x25, 0x50, 0x44, 0x46, 0x2d]],
  ["a script with an interpreter line", [0x23, 0x21]],
];
const ZIP = [0x50, 0x4b, 0x03, 0x04];

/** Size and type checks before anything is stored: refusals store nothing. */
export function validateContent(bytes: Uint8Array, declaredType: string | undefined): string {
  if (bytes.byteLength === 0) throw new ContributionError("empty", "the content is empty");
  if (bytes.byteLength > MAX_CONTRIBUTION_BYTES)
    throw new ContributionError("too_large", `the content is larger than ${MAX_CONTRIBUTION_BYTES} bytes`);
  const mediaType = contributionMediaType(declaredType);
  for (const [what, sig] of EXECUTABLE)
    if (startsWith(bytes, sig))
      throw new ContributionError("unsupported_media_type", `the content is ${what}, not ${mediaType}`);
  const zip = startsWith(bytes, ZIP);
  if (mediaType === "application/epub+zip" && !zip)
    throw new ContributionError("unsupported_media_type", "the content is not an EPUB (no ZIP container)");
  if (mediaType !== "application/epub+zip" && zip)
    throw new ContributionError("unsupported_media_type", `the content is a ZIP archive, not ${mediaType}`);
  return mediaType;
}

function cleanFileName(name: string | undefined): string | null {
  if (!name) return null;
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are removed
  const base = (name.split(/[\\/]/).pop() ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return base.length === 0 ? null : base.slice(0, 255);
}

interface Row {
  id: string;
  uploader_id: string;
  status: ContributionStatus;
  provenance: { origin: string; obtained: string };
  rights_claim: { basis: RightsBasis; statement: string; licence: string | null };
  consent: {
    version: string;
    text_sha256: string;
    store: boolean;
    process: boolean;
    publish: boolean;
    given_at: string;
  };
  metadata: ContributionMetadata;
  metadata_revision: number;
  current_version: number;
  work_id: string | null;
  edition_id: string | null;
  created_at: Date | string;
  updated_at: Date | string;
  submitted_at: Date | string | null;
  published_at: Date | string | null;
}

const ROW = `id::text, uploader_id::text, status, provenance, rights_claim, consent, metadata, metadata_revision,
  current_version, work_id::text, edition_id::text, created_at, updated_at, submitted_at, published_at`;

async function load(sql: Sql, id: string, lock = false): Promise<Row> {
  if (!UUID.test(id)) throw new ContributionError("not_found", `no contribution ${id}`);
  const row = await maybeOne<Row>(
    sql,
    `select ${ROW} from contribution where id = $1${lock ? " for update" : ""}`,
    [id],
  );
  if (!row) throw new ContributionError("not_found", `no contribution ${id}`);
  return row;
}

function notPublished(c: Row): void {
  if (c.status === "published")
    throw new ContributionError(
      "conflict",
      "the contribution is published; corrections go through the catalogue (M04-T08)",
    );
}

async function currentArtifact(sql: Sql, c: Row): Promise<string | null> {
  if (c.current_version === 0) return null;
  const v = await one<{ artifact_id: string }>(
    sql,
    "select artifact_id::text from contribution_version where contribution_id = $1 and version = $2",
    [c.id, c.current_version],
  );
  return v.artifact_id;
}

/**
 * New content (the first, or a new version): checked, stored unchanged under the contribution, and
 * sent to the isolated parser. Earlier versions are kept; a submitted or rejected contribution goes
 * back to draft.
 */
export async function addVersion(
  db: Database,
  stores: StoreSet,
  actor: Actor,
  contributionId: string,
  input: { bytes: Uint8Array; mediaType: string | undefined; fileName?: string; reason?: string },
  correlationId?: string,
): Promise<{ version: number; artifactId: string; sha256: string; processing: string }> {
  authorize(actor, "contribution.upload");
  if (actor.kind !== "principal")
    throw new ContributionError("forbidden", "contributions are made by named staff");
  const before = await load(db, contributionId);
  notPublished(before);
  const mediaType = validateContent(input.bytes, input.mediaType);
  const reason = text(input.reason, "reason", 2000, false);
  const stored = await insertOriginal(
    db,
    stores,
    actor,
    {
      bytes: input.bytes,
      mediaType,
      owner: { kind: "contribution", id: contributionId },
      acquisitionMethod: "contribution",
    },
    {
      action: "acquire",
      basis: "contributor_declaration",
      contributionId,
      uploader: actor.id,
      rightsClaim: before.rights_claim,
      consent: { version: before.consent.version, text_sha256: before.consent.text_sha256 },
    },
    correlationId,
  );
  const version = await db.transaction(async (tx) => {
    const c = await load(tx, contributionId, true);
    notPublished(c);
    const same = await maybeOne<{ version: number }>(
      tx,
      "select version from contribution_version where contribution_id = $1 and artifact_id = $2",
      [contributionId, stored.artifactId],
    );
    if (same) throw new ContributionError("conflict", `this content is already version ${same.version}`);
    const next = c.current_version + 1;
    await tx.query(
      `insert into contribution_version(contribution_id, version, artifact_id, uploaded_by, file_name, reason)
       values ($1, $2, $3, $4, $5, $6)`,
      [contributionId, next, stored.artifactId, actor.id, cleanFileName(input.fileName), reason],
    );
    await tx.query(
      `update contribution set current_version = $2, status = 'draft', submitted_at = null, updated_at = now()
        where id = $1`,
      [contributionId, next],
    );
    await recordAudit(tx, {
      actor,
      action: "contribution.version",
      objectKind: "contribution",
      objectId: contributionId,
      details: { version: next, artifactId: stored.artifactId, sha256: stored.sha256, mediaType },
      correlationId: correlationId ?? null,
    });
    return next;
  });
  let processing = "pending";
  try {
    processing = (
      await requestParse(db, PROCESSOR, stored.artifactId, correlationId ? { correlationId } : {})
    ).status;
  } catch (e) {
    // The content is kept; the contribution shows extraction as not requested, and retry asks again.
    console.error(
      JSON.stringify({ event: "contribution.parse_request_failed", contributionId, error: String(e) }),
    );
    processing = "not_requested";
  }
  return { version, artifactId: stored.artifactId, sha256: stored.sha256, processing };
}

/** Records each changed field as an edit (who, when, why, before and after); a new revision voids any review. */
export async function editMetadata(
  db: Database,
  actor: Actor,
  contributionId: string,
  input: { expectedRevision: number; reason: string; changes: Record<string, unknown> },
  correlationId?: string,
): Promise<{ revision: number; changed: Field[] }> {
  authorize(actor, "contribution.upload");
  if (actor.kind !== "principal") throw new ContributionError("forbidden", "edits are made by named staff");
  const reason = text(input?.reason, "reason", 2000, true) as string;
  const changes = input?.changes ?? {};
  if (typeof changes !== "object" || Array.isArray(changes))
    throw new ContributionError("invalid", "changes must be an object of metadata fields", "changes");
  const proposed = new Map<Field, ContributionMetadata[Field]>();
  for (const [k, v] of Object.entries(changes)) {
    if (!(METADATA_FIELDS as readonly string[]).includes(k))
      throw new ContributionError("invalid", `unknown metadata field "${k}"`, k);
    proposed.set(k as Field, fieldValue(k as Field, v));
  }
  const work = proposed.get("work") as ContributionMetadata["work"] | undefined;
  if (work?.kind === "existing") await existingWork(db, work.id);
  return db.transaction(async (tx) => {
    const c = await load(tx, contributionId, true);
    notPublished(c);
    if (input.expectedRevision !== c.metadata_revision)
      throw new ContributionError(
        "conflict",
        `the metadata changed since revision ${input.expectedRevision}; it is now at revision ${c.metadata_revision}`,
        "expected_revision",
      );
    const changed = [...proposed].filter(([f, v]) => JSON.stringify(c.metadata[f]) !== JSON.stringify(v));
    if (changed.length === 0) throw new ContributionError("conflict", "nothing changes", "changes");
    const revision = c.metadata_revision + 1;
    const metadata = { ...c.metadata, ...Object.fromEntries(changed) };
    for (const [field, after] of changed)
      await tx.query(
        `insert into contribution_edit(contribution_id, revision, field, before, after, edited_by, reason)
         values ($1, $2, $3, $4, $5, $6, $7)`,
        [
          contributionId,
          revision,
          field,
          JSON.stringify(c.metadata[field]),
          JSON.stringify(after),
          actor.id,
          reason,
        ],
      );
    await tx.query(
      `update contribution set metadata = $2, metadata_revision = $3, status = 'draft', submitted_at = null,
              updated_at = now()
        where id = $1`,
      [contributionId, JSON.stringify(metadata), revision],
    );
    await recordAudit(tx, {
      actor,
      action: "contribution.edit",
      objectKind: "contribution",
      objectId: contributionId,
      before: c.metadata,
      after: metadata,
      details: { revision, fields: changed.map(([f]) => f), reason },
      correlationId: correlationId ?? null,
    });
    return { revision, changed: changed.map(([f]) => f) };
  });
}

/** Sends the current version and metadata to rights review. */
export async function submitForReview(
  db: Database,
  actor: Actor,
  contributionId: string,
  correlationId?: string,
): Promise<void> {
  authorize(actor, "contribution.upload");
  await db.transaction(async (tx) => {
    const c = await load(tx, contributionId, true);
    if (c.status !== "draft" && c.status !== "rejected")
      throw new ContributionError("conflict", `a ${c.status} contribution is not submitted again`);
    if (!c.consent.publish)
      throw new ContributionError(
        "conflict",
        "the uploader did not consent to publication, so it cannot be submitted",
      );
    const artifact = await currentArtifact(tx, c);
    if (!artifact) throw new ContributionError("conflict", "there is no content yet");
    const p = await processingState(tx, artifact);
    if (p?.status !== "succeeded")
      throw new ContributionError("conflict", "the current version has not been parsed successfully");
    if (!c.metadata.title)
      throw new ContributionError("conflict", "a title is needed before review", "title");
    await tx.query(
      "update contribution set status = 'submitted', submitted_at = now(), updated_at = now() where id = $1",
      [contributionId],
    );
    await recordAudit(tx, {
      actor,
      action: "contribution.submit",
      objectKind: "contribution",
      objectId: contributionId,
      details: { version: c.current_version, metadataRevision: c.metadata_revision },
      correlationId: correlationId ?? null,
    });
  });
}

export interface ReviewInput {
  decision: "approved" | "rejected";
  /** The version and metadata revision the reviewer saw; anything newer is refused. */
  version: number;
  metadataRevision: number;
  /** approved: the rights basis recorded with each decision; rejected: what must change. */
  basis: string;
  /** approved: "full" publishes metadata and text; "metadata_only" the record without the text. */
  scope?: "full" | "metadata_only";
  licence?: string | null;
  attribution?: string | null;
}

const EDITION_ACTIONS: Record<"full" | "metadata_only", RightsAction[]> = {
  full: ["acquire", "preserve", "transform", "discover", "index_metadata", "redistribute"],
  metadata_only: ["acquire", "preserve", "transform", "discover", "index_metadata"],
};
const WORK_ACTIONS: RightsAction[] = ["discover", "index_metadata"];

/**
 * The rights review. Only a reviewer or admin who is not the uploader reviews, and only what they
 * saw. Approval publishes atomically; rejection sends the contribution back with the reason.
 */
export async function reviewContribution(
  db: Database,
  actor: Actor,
  contributionId: string,
  input: ReviewInput,
  correlationId?: string,
): Promise<{ status: ContributionStatus; reviewId: string; workId?: string; editionId?: string }> {
  authorize(actor, "contribution.review");
  if (actor.kind !== "principal") throw new ContributionError("forbidden", "reviews are made by named staff");
  if (input?.decision !== "approved" && input?.decision !== "rejected")
    throw new ContributionError("invalid", "decision must be approved or rejected", "decision");
  const basis = text(input.basis, "basis", 2000, true) as string;
  const scope = input.decision === "approved" ? input.scope : undefined;
  if (input.decision === "approved" && scope !== "full" && scope !== "metadata_only")
    throw new ContributionError("invalid", "scope must be full or metadata_only", "scope");
  const licence = text(input.licence, "licence", 200, false);
  const attribution = text(input.attribution, "attribution", 500, false);
  return db.transaction(async (tx) => {
    const c = await load(tx, contributionId, true);
    if (c.uploader_id === actor.id)
      throw new ContributionError(
        "self_review",
        "the uploader cannot review their own contribution; another reviewer must",
      );
    if (c.status !== "submitted")
      throw new ContributionError(
        "conflict",
        `only a submitted contribution is reviewed; this one is ${c.status}`,
      );
    if (input.version !== c.current_version || input.metadataRevision !== c.metadata_revision)
      throw new ContributionError(
        "conflict",
        `the contribution changed since you saw it (now version ${c.current_version}, revision ${c.metadata_revision})`,
      );
    const { id: reviewId } = await one<{ id: string }>(
      tx,
      `insert into contribution_review(contribution_id, version, metadata_revision, reviewer_id, decision, basis, scope,
         licence, attribution)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id::text`,
      [
        contributionId,
        c.current_version,
        c.metadata_revision,
        actor.id,
        input.decision,
        basis,
        scope ?? null,
        licence,
        attribution,
      ],
    );
    if (input.decision === "rejected") {
      await tx.query("update contribution set status = 'rejected', updated_at = now() where id = $1", [
        contributionId,
      ]);
      await recordAudit(tx, {
        actor,
        action: "contribution.reject",
        objectKind: "contribution",
        objectId: contributionId,
        details: { reviewId, version: c.current_version, metadataRevision: c.metadata_revision },
        correlationId: correlationId ?? null,
      });
      return { status: "rejected" as const, reviewId };
    }

    const m = c.metadata;
    const title = m.title as string;
    let workId: string;
    const newWork = m.work.kind === "new";
    if (m.work.kind === "existing") {
      await existingWork(tx, m.work.id);
      workId = m.work.id;
    } else {
      workId = await createWork(
        tx,
        actor,
        {
          title,
          creators: m.creators.map((name) => ({ name, kind: "unknown" as const, role: "creator" as const })),
        },
        correlationId,
      );
    }
    const editionId = await createEdition(
      tx,
      actor,
      {
        workId,
        title,
        ...(m.language ? { language: m.language } : {}),
        ...(m.edition_statement ? { editionStatement: m.edition_statement } : {}),
        ...(m.publisher ? { publisher: m.publisher } : {}),
        published: m.date ? parseHistoricalDate(m.date) : null,
      },
      correlationId,
    );
    await tx.query(
      `update contribution set status = 'published', work_id = $2, edition_id = $3, published_at = now(),
              updated_at = now()
        where id = $1`,
      [contributionId, workId, editionId],
    );
    const original = (await currentArtifact(tx, c)) as string;
    const moved = await tx.query<{ id: string }>(
      `update artifact set edition_id = $2, contribution_id = null
        where contribution_id = $1 and (id = $3 or derived_from = $3) returning id::text`,
      [contributionId, editionId, original],
    );
    const evidence = `contribution ${contributionId} version ${c.current_version}, review ${reviewId}; uploader's claim: ${c.rights_claim.basis}`;
    const decide = (object: { kind: "work" | "edition"; id: string }, action: RightsAction) =>
      recordRightsDecision(tx, actor, {
        object,
        action,
        decision: "granted",
        basis: `contribution review: ${basis}`,
        basisEvidence: evidence,
        ...(licence ? { license: licence } : {}),
        ...(attribution ? { attribution } : {}),
        ...(correlationId ? { correlationId } : {}),
      });
    for (const action of EDITION_ACTIONS[scope as "full" | "metadata_only"])
      await decide({ kind: "edition", id: editionId }, action);
    if (newWork) for (const action of WORK_ACTIONS) await decide({ kind: "work", id: workId }, action);
    await recordAudit(tx, {
      actor,
      action: "contribution.publish",
      objectKind: "contribution",
      objectId: contributionId,
      details: {
        reviewId,
        scope,
        workId,
        editionId,
        newWork,
        artifacts: moved.rows.map((r) => r.id).sort(),
        version: c.current_version,
        metadataRevision: c.metadata_revision,
      },
      correlationId: correlationId ?? null,
    });
    return { status: "published" as const, reviewId, workId, editionId };
  });
}

/** Asks again for the current version to be parsed after a failure (not after quarantine). */
export async function retryProcessing(
  db: Database,
  actor: Actor,
  contributionId: string,
  correlationId?: string,
): Promise<{ status: string }> {
  authorize(actor, "contribution.upload");
  const c = await load(db, contributionId);
  notPublished(c);
  const artifact = await currentArtifact(db, c);
  if (!artifact) throw new ContributionError("conflict", "there is no content yet");
  const p = await processingState(db, artifact);
  if (p && p.status !== "failed")
    throw new ContributionError("conflict", `text extraction is ${p.status}; only a failure is retried`);
  const r = await requestParse(db, PROCESSOR, artifact, {
    retry: true,
    ...(correlationId ? { correlationId } : {}),
  });
  return { status: r.status };
}

export interface Progress {
  /** A stable code for the state, and the sentence staff read (AX-028.02: never an endless spinner). */
  state:
    | "awaiting_content"
    | "extraction_not_requested"
    | "extraction_pending"
    | "quarantined"
    | "extraction_failed"
    | "ready"
    | "submitted"
    | "rejected"
    | "published";
  message: string;
}

export function progressOf(
  c: Pick<Row, "status" | "current_version">,
  p: { status: string; reason: string | null; detail: string | null } | null,
  lastReview?: { basis: string } | null,
): Progress {
  if (c.status === "published") return { state: "published", message: "Published." };
  if (c.status === "submitted")
    return { state: "submitted", message: "Submitted; waiting for a rights review by another reviewer." };
  if (c.current_version === 0)
    return { state: "awaiting_content", message: "Waiting for content: upload a file or paste text." };
  if (!p)
    return {
      state: "extraction_not_requested",
      message: "Uploaded; text extraction was not requested. Ask again with “Retry extraction”.",
    };
  if (p.status === "pending")
    return { state: "extraction_pending", message: "Uploaded; text extraction pending." };
  if (p.status === "quarantined")
    return {
      state: "quarantined",
      message:
        `Quarantined: ${p.reason}. ${p.detail ?? ""} The file is kept but never published; upload a new version.`
          .replace(/\s+/g, " ")
          .trim(),
    };
  if (p.status === "failed")
    return {
      state: "extraction_failed",
      message: `Text extraction failed: ${p.reason}. ${p.detail ?? ""} Retry, or upload a new version.`
        .replace(/\s+/g, " ")
        .trim(),
    };
  if (c.status === "rejected")
    return {
      state: "rejected",
      message: `Changes requested by the reviewer: ${lastReview?.basis ?? ""}`.trim(),
    };
  return { state: "ready", message: "Text extracted. Check the metadata, then submit for rights review." };
}

const iso = (d: Date | string | null) => (d === null ? null : new Date(d).toISOString());

/** Everything staff need about one contribution, with what this actor may do next. */
export async function getContribution(db: Database, actor: Actor, contributionId: string) {
  authorize(actor, "contribution.upload");
  const c = await load(db, contributionId);
  const versions = await db.query<{
    version: number;
    artifact_id: string;
    uploaded_by: string;
    uploader_name: string;
    uploaded_at: Date | string;
    file_name: string | null;
    reason: string | null;
    sha256: string;
    media_type: string;
    byte_size: string | number;
  }>(
    `select v.version, v.artifact_id::text, v.uploaded_by::text, p.display_name as uploader_name, v.uploaded_at,
            v.file_name, v.reason, a.sha256, a.media_type, a.byte_size
       from contribution_version v join artifact a on a.id = v.artifact_id join principal p on p.id = v.uploaded_by
      where v.contribution_id = $1 order by v.version desc`,
    [contributionId],
  );
  const processing = new Map<
    string,
    { status: string; reason: string | null; detail: string | null; extracted: unknown }
  >();
  for (const v of versions.rows) {
    const p = await maybeOne<{
      status: string;
      reason: string | null;
      detail: string | null;
      extracted: unknown;
    }>(
      db,
      `select status, reason, detail, extracted from artifact_processing
        where artifact_id = $1 and processor = $2 and processor_version = $3`,
      [v.artifact_id, PARSER_NAME, PARSER_VERSION],
    );
    if (p) processing.set(v.artifact_id, p);
  }
  const edits = await db.query<{
    revision: number;
    field: string;
    before: unknown;
    after: unknown;
    edited_by: string;
    editor_name: string;
    edited_at: Date | string;
    reason: string;
  }>(
    `select e.revision, e.field, e.before, e.after, e.edited_by::text, p.display_name as editor_name, e.edited_at, e.reason
       from contribution_edit e join principal p on p.id = e.edited_by
      where e.contribution_id = $1 order by e.id desc`,
    [contributionId],
  );
  const reviews = await db.query<{
    id: string;
    version: number;
    metadata_revision: number;
    reviewer_id: string;
    reviewer_name: string;
    decision: string;
    basis: string;
    scope: string | null;
    licence: string | null;
    attribution: string | null;
    decided_at: Date | string;
  }>(
    `select r.id::text, r.version, r.metadata_revision, r.reviewer_id::text, p.display_name as reviewer_name, r.decision,
            r.basis, r.scope, r.licence, r.attribution, r.decided_at
       from contribution_review r join principal p on p.id = r.reviewer_id
      where r.contribution_id = $1 order by r.decided_at desc, r.id`,
    [contributionId],
  );
  const current = versions.rows.find((v) => v.version === c.current_version) ?? null;
  const currentProcessing = current ? (processing.get(current.artifact_id) ?? null) : null;
  // Exact duplicates: the same bytes stored as another original anywhere in the library.
  const duplicates = current
    ? (
        await db.query<{
          artifact_id: string;
          contribution_id: string | null;
          edition_id: string | null;
          work_id: string | null;
        }>(
          `select id::text as artifact_id, contribution_id::text, edition_id::text,
                  coalesce(work_id, (select e.work_id from edition e where e.id = artifact.edition_id))::text as work_id
             from artifact where sha256 = $1 and representation = 'original' and id <> $2 order by created_at limit 20`,
          [current.sha256, current.artifact_id],
        )
      ).rows
    : [];
  // Possible duplicates in the catalogue by title: shown to staff, never linked by themselves.
  const similarWorks = c.metadata.title
    ? (
        await db.query<{ id: string; title: string; score: number }>(
          `select id::text, title, round(similarity(title_normalized, $1)::numeric, 2)::float8 as score
             from work where lifecycle = 'active' and title_normalized % $1
            order by score desc, id limit 5`,
          [normalizeTitle(c.metadata.title)],
        )
      ).rows
    : [];
  const self = actor.kind === "principal" && actor.id === c.uploader_id;
  const uploader = await one<{ name: string }>(
    db,
    "select display_name as name from principal where id = $1",
    [c.uploader_id],
  );
  const editable = c.status !== "published";
  return {
    id: c.id,
    status: c.status,
    progress: progressOf(c, currentProcessing, reviews.rows[0] ?? null),
    uploader: { id: c.uploader_id, name: uploader.name },
    provenance: c.provenance,
    rights_claim: c.rights_claim,
    consent: c.consent,
    metadata: c.metadata,
    metadata_revision: c.metadata_revision,
    current_version: c.current_version,
    suggestions: (currentProcessing?.extracted ?? null) as {
      title: string | null;
      language: string | null;
    } | null,
    versions: versions.rows.map((v) => {
      const p = processing.get(v.artifact_id) ?? null;
      return {
        version: v.version,
        artifact_id: v.artifact_id,
        sha256: v.sha256,
        media_type: v.media_type,
        byte_size: Number(v.byte_size),
        file_name: v.file_name,
        reason: v.reason,
        uploaded_by: { id: v.uploaded_by, name: v.uploader_name },
        uploaded_at: iso(v.uploaded_at),
        processing: p ? { status: p.status, reason: p.reason, detail: p.detail } : null,
      };
    }),
    edits: edits.rows.map((e) => ({
      revision: e.revision,
      field: e.field,
      before: e.before,
      after: e.after,
      edited_by: { id: e.edited_by, name: e.editor_name },
      edited_at: iso(e.edited_at),
      reason: e.reason,
    })),
    reviews: reviews.rows.map((r) => ({
      id: r.id,
      version: r.version,
      metadata_revision: r.metadata_revision,
      reviewer: { id: r.reviewer_id, name: r.reviewer_name },
      decision: r.decision,
      basis: r.basis,
      scope: r.scope,
      licence: r.licence,
      attribution: r.attribution,
      decided_at: iso(r.decided_at),
    })),
    duplicates,
    similar_works: similarWorks,
    work_id: c.work_id,
    edition_id: c.edition_id,
    created_at: iso(c.created_at),
    updated_at: iso(c.updated_at),
    submitted_at: iso(c.submitted_at),
    published_at: iso(c.published_at),
    allowed: {
      upload: editable,
      edit: editable,
      submit:
        (c.status === "draft" || c.status === "rejected") &&
        c.consent.publish &&
        currentProcessing?.status === "succeeded" &&
        Boolean(c.metadata.title),
      retry: editable && currentProcessing?.status === "failed",
      review:
        c.status === "submitted" &&
        !self &&
        actor.kind === "principal" &&
        (actor.roles.has("reviewer") || actor.roles.has("admin")),
      self_review_blocked: c.status === "submitted" && self,
    },
  };
}

export type ContributionView = Awaited<ReturnType<typeof getContribution>>;

/** Contributions, newest change first, with their progress. */
export async function listContributions(
  db: Database,
  actor: Actor,
  options: { status?: ContributionStatus; limit?: number } = {},
) {
  authorize(actor, "contribution.upload");
  if (options.status && !["draft", "submitted", "rejected", "published"].includes(options.status))
    throw new ContributionError(
      "invalid",
      "status must be draft, submitted, rejected or published",
      "status",
    );
  const limit = Math.min(Math.max(options.limit ?? 100, 1), 200);
  const { rows } = await db.query<{
    id: string;
    status: ContributionStatus;
    title: string | null;
    current_version: number;
    uploader_id: string;
    uploader_name: string;
    updated_at: Date | string;
    p_status: string | null;
    p_reason: string | null;
    p_detail: string | null;
    last_basis: string | null;
  }>(
    `select c.id::text, c.status, c.metadata ->> 'title' as title, c.current_version, c.uploader_id::text,
            u.display_name as uploader_name, c.updated_at, p.status as p_status, p.reason as p_reason, p.detail as p_detail,
            (select r.basis from contribution_review r where r.contribution_id = c.id order by r.decided_at desc limit 1) as last_basis
       from contribution c join principal u on u.id = c.uploader_id
       left join contribution_version v on v.contribution_id = c.id and v.version = c.current_version
       left join artifact_processing p on p.artifact_id = v.artifact_id and p.processor = $1 and p.processor_version = $2
      where ($3::text is null or c.status = $3)
      order by c.updated_at desc, c.id limit $4`,
    [PARSER_NAME, PARSER_VERSION, options.status ?? null, limit],
  );
  return rows.map((r) => ({
    id: r.id,
    status: r.status,
    title: r.title,
    current_version: r.current_version,
    uploader: { id: r.uploader_id, name: r.uploader_name },
    updated_at: iso(r.updated_at),
    progress: progressOf(
      r,
      r.p_status ? { status: r.p_status, reason: r.p_reason, detail: r.p_detail } : null,
      r.last_basis ? { basis: r.last_basis } : null,
    ),
  }));
}

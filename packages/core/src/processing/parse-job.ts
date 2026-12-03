// Parsing stored originals into reader documents, as durable jobs (M04-T03, ADR-010; AX-028.02,
// AX-030.02). requestParse records "pending" and enqueues one job per original and parser version;
// the handler reads the original through the fixity check, needs a granted `transform` decision,
// runs the isolated parser and stores the result as a derivative. The original is only ever read:
// a parse that fails, is quarantined or is killed leaves its bytes and checksum as they were.
//
// Every outcome is recorded in artifact_processing, so the state is always explained:
//   pending → succeeded (with the derivative)
//           → quarantined (reason: why the input was refused, e.g. zip_bomb)
//           → failed (reason: parse_timeout, parse_memory, parse_crash, parse_protocol,
//                     transform_not_permitted or original_unavailable)
// and the job itself ends failed with the same class and message (last_error_class, last_error).
// A store or database that cannot be reached is retried by the queue instead.
import { evaluateRights, type RightsEvaluation } from "../admission/rights.ts";
import { enqueue, type Job, type JobHandler, PermanentJobError } from "../compute/jobs.ts";
import { type Actor, authorize, systemActor } from "../identity/authz.ts";
import { PARSER_NAME, PARSER_VERSION, READER_MEDIA_TYPE } from "../parser/limits.ts";
import { recordAudit } from "../platform/audit.ts";
import { type Database, maybeOne, one, type Sql } from "../platform/db.ts";
import {
  type ArtifactOwner,
  ArtifactUnavailableError,
  type ConsentBasis,
  insertDerivative,
  readArtifact,
  type StoreSet,
  writeCopies,
} from "../storage/artifacts.ts";
import { originalKey } from "../storage/object-store.ts";
import { type RunOptions, runParser } from "./run-parser.ts";

export const PARSE_QUEUE = "artifacts";
export const PARSE_KIND = "artifact.parse";

export type ProcessingStatus = "pending" | "succeeded" | "quarantined" | "failed";

export interface ProcessingState {
  status: ProcessingStatus;
  reason: string | null;
  detail: string | null;
  derivativeId: string | null;
  jobId: number | null;
}

/** A parse that ends for a stated reason: the job fails with that class and is not retried. */
export class ParseJobError extends PermanentJobError {
  constructor(errorClass: string, message: string) {
    super(message);
    this.name = errorClass;
  }
}

export async function processingState(sql: Sql, artifactId: string): Promise<ProcessingState | null> {
  const row = await maybeOne<{
    status: ProcessingStatus;
    reason: string | null;
    detail: string | null;
    derivative_id: string | null;
    job_id: number | null;
  }>(
    sql,
    `select status, reason, detail, derivative_id::text, job_id::int from artifact_processing
      where artifact_id = $1 and processor = $2 and processor_version = $3`,
    [artifactId, PARSER_NAME, PARSER_VERSION],
  );
  return row
    ? {
        status: row.status,
        reason: row.reason,
        detail: row.detail,
        derivativeId: row.derivative_id,
        jobId: row.job_id,
      }
    : null;
}

/**
 * Asks for a stored original to be parsed by this parser version. Idempotent: an existing request
 * is returned as it stands. `retry` re-queues one that failed (not one that was quarantined: the
 * same input would be refused again).
 */
export async function requestParse(
  db: Database,
  actor: Actor,
  artifactId: string,
  options: { retry?: boolean; correlationId?: string } = {},
): Promise<{ jobId: number; created: boolean; status: ProcessingStatus }> {
  authorize(actor, "artifact.process");
  return db.transaction(async (tx) => {
    const original = await maybeOne<{ id: string }>(
      tx,
      `select id::text from artifact where id = $1 and representation = 'original' and storage_locator is not null
        for update`,
      [artifactId],
    );
    if (!original) throw new Error(`artifact ${artifactId} is not a stored original`);
    const existing = await processingState(tx, artifactId);
    if (existing && !(options.retry && existing.status === "failed"))
      return { jobId: existing.jobId as number, created: false, status: existing.status };
    const { id: jobId } = await enqueue(tx, actor, {
      queue: PARSE_QUEUE,
      kind: PARSE_KIND,
      payload: { artifactId },
      idempotencyKey: `parse:${artifactId}:${PARSER_VERSION}${existing ? `:after-job-${existing.jobId}` : ""}`,
      maxAttempts: 3,
    });
    await tx.query(
      `insert into artifact_processing(artifact_id, processor, processor_version, status, job_id)
       values ($1, $2, $3, 'pending', $4)
       on conflict (artifact_id, processor, processor_version) do update
         set status = 'pending', reason = null, detail = null, job_id = $4, requested_at = now(), updated_at = now()`,
      [artifactId, PARSER_NAME, PARSER_VERSION, jobId],
    );
    await recordAudit(tx, {
      actor,
      action: "artifact.parse.request",
      objectKind: "artifact",
      objectId: artifactId,
      details: { processor: PARSER_NAME, processorVersion: PARSER_VERSION, jobId, retry: Boolean(existing) },
      correlationId: options.correlationId ?? null,
    });
    return { jobId, created: true, status: "pending" };
  });
}

async function settle(
  sql: Sql,
  artifactId: string,
  job: Job,
  status: "quarantined" | "failed",
  reason: string,
  detail: string,
): Promise<never> {
  await sql.query(
    `update artifact_processing set status = $4, reason = $5, detail = $6, updated_at = now()
      where artifact_id = $1 and processor = $2 and processor_version = $3 and job_id = $7`,
    [artifactId, PARSER_NAME, PARSER_VERSION, status, reason, detail.slice(0, 2000), job.id],
  );
  throw new ParseJobError(
    status === "quarantined" ? "quarantined" : reason,
    `${reason}: ${detail}`.slice(0, 2000),
  );
}

/** The handler for PARSE_KIND jobs. `options` sets the parser's limits (tests inject faults here). */
export function parseJobHandler(db: Database, stores: StoreSet, options: RunOptions = {}): JobHandler {
  const actor = systemActor("system:parser");
  return async (job) => {
    const artifactId = String(job.payload.artifactId ?? "");
    const a = await one<{
      media_type: string;
      sha256: string;
      edition_id: string | null;
      work_id: string | null;
      contribution_id: string | null;
    }>(
      db,
      `select media_type, sha256, edition_id::text, work_id::text, contribution_id::text from artifact
        where id = $1 and representation = 'original' and storage_locator is not null`,
      [artifactId],
    );
    const owner: ArtifactOwner = a.edition_id
      ? { kind: "edition", id: a.edition_id }
      : a.contribution_id
        ? { kind: "contribution", id: a.contribution_id }
        : { kind: "work", id: a.work_id as string };
    let rights: RightsEvaluation | ConsentBasis;
    if (owner.kind === "contribution") {
      // An unpublished contribution has no rights decisions (the database refuses them): it is
      // processed on its uploader's recorded consent to processing (M04-T06).
      const c = await one<{ process: boolean | null; version: string | null }>(
        db,
        "select (consent ->> 'process')::boolean as process, consent ->> 'version' as version from contribution where id = $1",
        [owner.id],
      );
      if (c.process !== true)
        return settle(db, artifactId, job, "failed", "transform_not_permitted", "no consent to processing");
      rights = {
        allowed: true,
        reason: "contributor_consent",
        contributionId: owner.id,
        consentVersion: c.version ?? "",
      };
    } else {
      const evaluation = await evaluateRights(db, owner, "transform");
      if (!evaluation.allowed)
        return settle(db, artifactId, job, "failed", "transform_not_permitted", evaluation.reason);
      rights = evaluation;
    }

    let original: { bytes: Uint8Array; sha256: string };
    try {
      original = await readArtifact(db, stores, artifactId);
    } catch (e) {
      // Damaged, missing or withdrawn: stated, not retried. Unreachable: the queue retries.
      if (e instanceof ArtifactUnavailableError && e.status !== "unreachable")
        return settle(db, artifactId, job, "failed", "original_unavailable", `the original is ${e.status}`);
      throw e;
    }

    const result = await runParser(original.bytes, a.media_type, options);
    if (result.status === "quarantined")
      return settle(db, artifactId, job, "quarantined", result.reason, result.detail);
    if (result.status === "failed")
      return settle(db, artifactId, job, "failed", result.errorClass, result.detail);

    const checks = await writeCopies(
      stores,
      originalKey(result.sha256),
      result.bytes,
      result.sha256,
      READER_MEDIA_TYPE,
    );
    return {
      result: {
        artifactId,
        derivativeSha256: result.sha256,
        sections: result.document.sections.length,
        omitted: result.document.omitted,
      },
      effects: async (tx) => {
        const d = await insertDerivative(
          tx,
          stores,
          actor,
          {
            original: { id: artifactId, sha256: original.sha256, owner },
            bytes: result.bytes,
            sha256: result.sha256,
            mediaType: READER_MEDIA_TYPE,
            processor: PARSER_NAME,
            processorVersion: PARSER_VERSION,
            rights,
            checks,
          },
          job.correlation_id,
        );
        await tx.query(
          `update artifact_processing set status = 'succeeded', reason = null, detail = null, derivative_id = $4,
                  extracted = $5, updated_at = now()
            where artifact_id = $1 and processor = $2 and processor_version = $3`,
          [
            artifactId,
            PARSER_NAME,
            PARSER_VERSION,
            d.artifactId,
            JSON.stringify({
              title: result.document.title,
              language: result.document.language,
              sections: result.document.sections.length,
              tocEntries: result.document.toc.length,
              notes: result.document.notes,
            }),
          ],
        );
      },
    };
  };
}
